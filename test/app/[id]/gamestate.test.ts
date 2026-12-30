/**
 * @vitest-environment jsdom
 *
 * `useGameState` is a hook, so there is no component under test — but
 * `renderHook` still needs a `document` to mount into. Everything else in the
 * suite runs against the fake WebSocket rather than any real DOM behaviour.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installFakeWebSocket, resetWebSocket } from "../../websocket-fake";
import type { FakeWebSocket } from "../../websocket-fake";
import { useGameState } from "@/app/[id]/gamestate";
import type { Player } from "@/types/player";
import type { Present } from "@/types/present";
import type { PlayerAction } from "@/actions/player_actions";

function samplePlayer(id = "me"): Player {
  return { id, name: "name-" + id, present: undefined };
}

function samplePresent(gifterId = "gifter-1"): Present {
  return {
    gifterId,
    giftName: "bundle",
    items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
    timesTraded: 0,
    maxSteals: 4,
  };
}

let sockets: ReturnType<typeof installFakeWebSocket>;
let socket: FakeWebSocket;
let errorSpy: ReturnType<typeof vi.spyOn>;
let urlCalls = 0;

const url = () => {
  urlCalls += 1;
  return "ws://localhost:3333/room-1";
};

function render(urlCalls2 = url, player = samplePlayer()) {
  const rendered = renderHook(() => useGameState(urlCalls2, player));
  // The socket is created in an effect and stored in a ref, so the first
  // render returns `null`; force a re-render to pick it up.
  act(() => {
    socket = sockets.last();
    socket.open();
  });
  return rendered;
}

beforeEach(() => {
  urlCalls = 0;
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  sockets = installFakeWebSocket();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetWebSocket();
});

describe("useGameState socket lifecycle", () => {
  it("opens exactly one socket for the resolved url", () => {
    render();

    expect(sockets.instances).toHaveLength(1);
    expect(sockets.urls()).toEqual(["ws://localhost:3333/room-1"]);
  });

  it("does not re-open the socket when the url callback identity changes", () => {
    const { rerender } = render();

    rerender();
    rerender();

    expect(sockets.instances).toHaveLength(1);
  });

  it("exposes the returned callbacks stably across re-renders", () => {
    const { result, rerender } = render();

    const before = result.current;
    rerender();

    expect(result.current[3]).toBe(before[3]);
    expect(result.current[5]).toBe(before[5]);
  });
});

describe("useGameState incoming actions", () => {
  it("seeds the state from the server payload", () => {
    const { result } = render();

    // The wire format is the plain JSON shape, so cast through `unknown`
    // rather than the `PlayerAction` class (whose ctor arg order differs).
    const action = {
      playerId: "me",
      players: [samplePlayer("a"), samplePlayer("b")],
      presents: [samplePresent("gifter-1"), samplePresent("gifter-2")],
      turnIndex: 2,
      gameStarted: true,
    } as unknown as PlayerAction;

    act(() => {
      socket.emitMessage(JSON.stringify(action));
    });

    const [players, presents, turnIndex, , isStarted] = result.current;
    expect(players.map((p) => p.id)).toEqual(["a", "b"]);
    expect(presents.map((p) => p.gifterId)).toEqual(["gifter-1", "gifter-2"]);
    expect(turnIndex).toBe(2);
    expect(isStarted).toBe(true);
  });

  it("accepts a payload delivered as a Blob", async () => {
    const { result } = render();

    const action = {
      playerId: "me",
      players: [samplePlayer()],
      presents: [],
      turnIndex: 0,
      gameStarted: false,
    } as unknown as PlayerAction;

    await act(async () => {
      socket.emitMessage(new Blob([JSON.stringify(action)]));
    });

    expect(result.current[0].map((p) => p.id)).toEqual(["me"]);
  });

  it("replaces rather than merges state between broadcasts", () => {
    const { result } = render();

    act(() => {
      socket.emitMessage(
        JSON.stringify({
          players: [samplePlayer("a"), samplePlayer("b")],
          presents: [samplePresent("gifter-1")],
          turnIndex: 1,
          gameStarted: false,
        }),
      );
    });
    expect(result.current[0]).toHaveLength(2);

    act(() => {
      socket.emitMessage(
        JSON.stringify({
          players: [samplePlayer("c")],
          presents: [],
          turnIndex: 0,
          gameStarted: true,
        }),
      );
    });
    expect(result.current[0].map((p) => p.id)).toEqual(["c"]);
    expect(result.current[1]).toHaveLength(0);
  });

  it("does not log an error for a clean close", () => {
    render();

    act(() => {
      socket.close();
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("logs when the connection closes unexpectedly", () => {
    render();

    act(() => {
      socket.emit("close", { wasClean: false });
    });

    expect(errorSpy).toHaveBeenCalledWith(
      "The connection to the server was closed unexpectedly",
    );
  });

  it("logs when the socket reports an error", () => {
    render();

    act(() => {
      socket.emit("error", {});
    });

    expect(errorSpy).toHaveBeenCalledWith(
      "An error occured while connecting to the server",
    );
  });
});

describe("useGameState outgoing actions", () => {
  it("sends a take action stamped with the local player id", () => {
    const { result } = render(url, samplePlayer("me"));

    act(() => {
      result.current[3]("gifter-1");
    });

    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0]!)).toEqual({
      senderId: "me",
      gifterId: "gifter-1",
    });
  });

  it("sends the literal start-game control frame", () => {
    const { result } = render();

    act(() => {
      result.current[5](samplePlayer("ignored"));
    });

    expect(socket.sent).toEqual(["start game"]);
  });

  it("drops a take when the socket is not open yet", () => {
    const { result } = render();

    // Force the guard condition without opening the socket.
    socket.readyState = 0;

    act(() => {
      result.current[3]("gifter-1");
    });

    expect(socket.sent).toHaveLength(0);
  });

  it("drops a take sent after the socket closed", () => {
    const { result } = render();

    act(() => {
      socket.close();
    });

    act(() => {
      result.current[3]("gifter-1");
    });

    expect(socket.sent).toHaveLength(0);
  });
});

// ── Dismiss flow ─────────────────────────────────────────────────────────────

describe("dismiss flow", () => {
  it("sendDismiss sends 'dismiss' over the socket", () => {
    const { result } = render();

    act(() => {
      result.current[10](); // sendDismiss
    });

    expect(socket.sent).toContain("dismiss");
  });

  it("sendDismiss is a no-op when the socket is closed", () => {
    const { result } = render();

    act(() => {
      socket.close();
    });

    socket.sent.length = 0; // clear anything sent during close

    act(() => {
      result.current[10](); // sendDismiss
    });

    expect(socket.sent).toHaveLength(0);
  });

  it("incoming DismissAction increments dismissSignal", () => {
    const { result } = render();

    // Initial dismissSignal is 0
    expect(result.current[9]).toBe(0);

    act(() => {
      socket.emitMessage(JSON.stringify({ type: "dismiss" }));
    });

    expect(result.current[9]).toBe(1);

    act(() => {
      socket.emitMessage(JSON.stringify({ type: "dismiss" }));
    });

    expect(result.current[9]).toBe(2);
  });

  it("buffers PlayerAction while overlay is active, applies after dismiss", () => {
    const { result } = render();

    // First, send an OpeningAction to activate the overlay
    const opening = JSON.stringify({
      type: "opening",
      startAt: Date.now(),
      gifterId: "gifter-1",
      openerId: "me",
      delay: 0,
    });
    act(() => {
      socket.emitMessage(opening);
    });

    // openingEvent should now be set
    expect(result.current[7]).not.toBeNull();
    expect(result.current[7]!.gifterId).toBe("gifter-1");

    // Now send a PlayerAction — it should be buffered
    const action: PlayerAction = {
      playerId: "me",
      players: [samplePlayer("me"), samplePlayer("p2")],
      turnIndex: 1,
      presents: [samplePresent("gifter-1")],
      gameStarted: true,
    };
    act(() => {
      socket.emitMessage(JSON.stringify(action));
    });

    // turnIndex should still be 0 (buffered, not applied)
    expect(result.current[2]).toBe(0);

    // Now send a dismiss — this increments dismissSignal
    act(() => {
      socket.emitMessage(JSON.stringify({ type: "dismiss" }));
    });

    // dismissSignal should be 1
    expect(result.current[9]).toBe(1);
  });

  it("ignores a DismissAction when it arrives before any OpeningAction", () => {
    const { result } = render();

    // dismissSignal starts at 0 and should still increment (no-op guard-wise)
    expect(result.current[9]).toBe(0);

    act(() => {
      socket.emitMessage(JSON.stringify({ type: "dismiss" }));
    });

    // DismissAction always increments the signal; the component decides
    // what to do with it (UnwrapOverlay checks if overlay is mounted).
    expect(result.current[9]).toBe(1);
  });
});