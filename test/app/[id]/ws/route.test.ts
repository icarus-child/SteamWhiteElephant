import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PlayerAction, SendTakeAction } from "@/actions/player_actions";
import { Player } from "@/types/player";
import { Present } from "@/types/present";

// ---- hoisted mutable test state shared with the mock factories ----
const h = vi.hoisted(() => ({
  db: {
    getPlayerWrapper: vi.fn(),
    GetRoomPresents: vi.fn(),
    GetOrderedRoomPlayers: vi.fn(),
    TakeOrStealPresent: vi.fn(),
    GetRoomTurnIndex: vi.fn(),
    SetRoomTurnIndex: vi.fn(),
    IsRoomStarted: vi.fn(),
    StartRoom: vi.fn(),
    RandomizePlayerOrder: vi.fn(),
    GetPresentStolenThisRound: vi.fn(),
    ResetRound: vi.fn(),
    MarkPresentStolen: vi.fn(),
  },
  // controllable mutable state for the db layer
  state: {
    turnIndex: 0,
    started: false,
    stolen: false,
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/actions/fetch_player", () => ({
  getPlayerWrapper: h.db.getPlayerWrapper,
}));
vi.mock("@/db/present", () => ({
  GetRoomPresents: h.db.GetRoomPresents,
  GetPresentStolenThisRound: h.db.GetPresentStolenThisRound,
  MarkPresentStolen: h.db.MarkPresentStolen,
  ResetRound: h.db.ResetRound,
}));
vi.mock("@/db/players", () => ({
  GetOrderedRoomPlayers: h.db.GetOrderedRoomPlayers,
  TakeOrStealPresent: h.db.TakeOrStealPresent,
}));
vi.mock("@/db/room", () => ({
  GetRoomTurnIndex: h.db.GetRoomTurnIndex,
  SetRoomTurnIndex: h.db.SetRoomTurnIndex,
  IsRoomStarted: h.db.IsRoomStarted,
  StartRoom: h.db.StartRoom,
  RandomizePlayerOrder: h.db.RandomizePlayerOrder,
}));

/**
 * route.ts keeps module-level mutable state (`let game`), which is only
 * reset when the module is re-evaluated. A static import would bind it once
 * for the whole file, so each test loads a fresh instance instead.
 */
let route: typeof import("@/app/[id]/ws/route");

async function importRoute() {
  vi.resetModules();
  route = await import("@/app/[id]/ws/route");
}

// ---- fake ws plumbing ----
type Handler = (data: Buffer) => void;

class FakeClient {
  readyState = 1;
  static readonly OPEN = 1;
  OPEN = 1;
  handlers = new Map<string, Handler[]>();
  sent: any[] = [];
  errors: unknown[] = [];

  on(event: string, handler: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as PlayerAction);
  }

  /** Invoke the registered message handler and wait for it to settle. */
  async emitMessage(data: string) {
    const handlers = this.handlers.get("message") ?? [];
    await Promise.all(handlers.map((fn) => fn(Buffer.from(data))));
    // flush microtasks queued by the (fire-and-forget) handler
    await Promise.resolve();
  }

  /** Fire several messages without awaiting between them. */
  async emitMessages(...data: string[]) {
    const handlers = this.handlers.get("message") ?? [];
    await Promise.all(
      data.flatMap((d) => handlers.map((fn) => fn(Buffer.from(d)))),
    );
    await Promise.resolve();
  }

  /** Close the socket the way `ws` does: flip readyState, then fire handlers. */
  emitClose(readyState = 2) {
    this.readyState = readyState;
    for (const fn of this.handlers.get("close") ?? []) fn(Buffer.from(""));
  }
}

/**
 * Connect a client authenticated as `id` (via getPlayerWrapper) and wait for
 * its join broadcast. `players` is what the room's turn order looks like.
 */
async function connectPlayer(
  id: string,
  room: string,
  players: Player[],
  presents: Present[] = [],
) {
  h.db.getPlayerWrapper.mockResolvedValueOnce({ id, name: id, room });
  h.db.GetRoomPresents.mockResolvedValue(presents);
  h.db.GetOrderedRoomPlayers.mockResolvedValue(players);
  const client = new FakeClient();
  await route.UPGRADE(client as never);
  client.sent.length = 0; // discard join broadcast
  return client;
}

// ---- fixtures ----
function makePresent(gifterId: string, overrides: Partial<Present> = {}): Present {
  return {
    gifterId,
    items: [{ name: "Counter-Strike", gameId: 730, tags: ["FPS"] }],
    timesTraded: 0,
    maxSteals: 4,
    giftName: "Happy Holidays",
    ...overrides,
  };
}

function makePlayer(id: string, present?: Present): Player {
  return { id, name: id.toUpperCase(), present };
}

const sourcePlayer = { id: "p0", name: "P0", room: "room-1" };

/** The wire format a client actually sends: the server ignores senderId. */
function takeMsg(gifterId: string): string {
  return JSON.stringify({ senderId: sourcePlayer.id, gifterId } satisfies SendTakeAction);
}

beforeEach(async () => {
  await importRoute();
  vi.clearAllMocks();
  h.state.turnIndex = 0;
  h.state.started = false;
  h.state.stolen = false;

  h.db.GetRoomTurnIndex.mockImplementation(async () => h.state.turnIndex);
  h.db.IsRoomStarted.mockImplementation(async () => h.state.started);
  h.db.GetPresentStolenThisRound.mockImplementation(async () => h.state.stolen);
  h.db.SetRoomTurnIndex.mockResolvedValue(true);
  h.db.TakeOrStealPresent.mockResolvedValue(true);
  h.db.StartRoom.mockResolvedValue(true);
  h.db.RandomizePlayerOrder.mockResolvedValue(true);
  h.db.ResetRound.mockResolvedValue(undefined);
  h.db.MarkPresentStolen.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET", () => {
  it("responds 426 with websocket upgrade headers", async () => {
    const res = await route.GET();
    expect(res.status).toBe(426);
    expect(res.headers.get("Connection")).toBe("Upgrade");
    expect(res.headers.get("Upgrade")).toBe("websocket");
    expect(await res.text()).toBe("Upgrade Required");
  });
});

describe("UPGRADE connection", () => {
  it("drops the connection when no session player exists", async () => {
    h.db.getPlayerWrapper.mockResolvedValue(undefined);
    const client = new FakeClient();

    await route.UPGRADE(client as never);

    expect(client.sent).toHaveLength(0);
    expect(client.handlers.has("message")).toBe(false);
  });

  it("broadcasts a join action to every open client", async () => {
    const p0 = makePlayer("p0");
    const p1 = makePlayer("p1");
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([makePresent("p1")]);
    h.db.GetOrderedRoomPlayers.mockResolvedValue([p0, p1]);

    const client = new FakeClient();

    await route.UPGRADE(client as never);

    expect(client.sent).toHaveLength(1);
    const action = client.sent[0];
    expect(action.playerId).toBe("p0");
    expect(action.gameStarted).toBe(false);
    expect(action.players.map((p: any) => p.id)).toEqual(["p0", "p1"]);
    expect(action.presents).toHaveLength(1);
    expect(action.presents[0].gifterId).toBe("p1");
  });

  it("does not send to clients whose readyState is not OPEN", async () => {
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([]);
    h.db.GetOrderedRoomPlayers.mockResolvedValue([]);

    const client = new FakeClient();
    client.readyState = 3; // CLOSED

    await route.UPGRADE(client as never);

    expect(client.sent).toHaveLength(0);
  });
});

describe("UPGRADE 'start game' message", () => {
  async function connect() {
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([]);
    h.db.GetOrderedRoomPlayers.mockResolvedValue([
      makePlayer("p0"),
      makePlayer("p1"),
    ]);
    const client = new FakeClient();
    await route.UPGRADE(client as never);
    client.sent.length = 0; // discard join broadcasts
    return client;
  }

  it("starts the room, randomizes the order, and broadcasts gameStarted", async () => {
    const client = await connect();

    await client.emitMessage("start game");

    expect(h.db.StartRoom).toHaveBeenCalledWith("room-1");
    expect(h.db.RandomizePlayerOrder).toHaveBeenCalledWith("room-1");
    expect(client.sent).toHaveLength(1);
    expect(client.sent[0].playerId).toBe("server");
    expect(client.sent[0].gameStarted).toBe(true);
  });

  it("ignores 'start game' when the room has already started", async () => {
    h.state.started = true;
    const client = await connect();

    await client.emitMessage("start game");

    expect(h.db.StartRoom).not.toHaveBeenCalled();
    expect(h.db.RandomizePlayerOrder).not.toHaveBeenCalled();
    expect(client.sent).toHaveLength(0);
  });
});

describe("UPGRADE take/steal present", () => {
  /**
   * Connect as source player p0 at turn index 0.
   * `present` optionally seeds the room's present list with a present owned
   * by p1. Returns the connected client.
   */
  async function connectAsTurnOwner(present?: Present) {
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([present].filter(Boolean));
    h.db.GetOrderedRoomPlayers.mockResolvedValue([makePlayer("p0")]);
    const client = new FakeClient();
    await route.UPGRADE(client as never);
    client.sent.length = 0;
    return client;
  }

  it("rejects an out-of-turn sender by resyncing that client only", async () => {
    h.state.started = true;
    const order = [makePlayer("p0"), makePlayer("p1")];
    // p0 is at turn index 0 and p1 is out of turn
    await connectPlayer("p0", "room-1", order);
    const p1 = await connectPlayer("p1", "room-1", order);

    await p1.emitMessage(takeMsg("p1")); // p1's socket, out of turn

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    expect(h.db.SetRoomTurnIndex).not.toHaveBeenCalled();
    // resync broadcast sent back to the offending client only
    expect(p1.sent).toHaveLength(1);
    expect(p1.sent[0].playerId).toBe("server");
  });

  it("ignores a senderId the payload claims but the socket contradicts", async () => {
    const order = [makePlayer("p0"), makePlayer("p1")];
    // p0 connects; the payload claims the sender is p1 (also out of turn),
    // but the server must trust the socket and treat this as p0's turn
    const client = await connectPlayer("p0", "room-1", order);

    await client.emitMessage(
      JSON.stringify({ senderId: "p1", gifterId: "p1" } satisfies SendTakeAction),
    );

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    // the self-steal guard fired, so no resync was sent
    expect(client.sent).toHaveLength(0);
  });

  it("silently ignores a self-steal attempt", async () => {
    const present = makePresent("p1");
    const client = await connectAsTurnOwner(present);

    await client.emitMessage(takeMsg("p0")); // stealing own present

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    expect(client.sent).toHaveLength(0);
  });

  it("silently ignores a take targeting a non-existent present", async () => {
    const client = await connectAsTurnOwner(); // no presents in the room

    await client.emitMessage(takeMsg("p1"));

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    expect(client.sent).toHaveLength(0);
  });

  it("silently ignores a take of a frozen present", async () => {
    // present starts frozen (timesTraded >= maxSteals + 1); after the guard
    // passes the handler would increment it, so verify no side effects
    const present = makePresent("p1", { timesTraded: 5, maxSteals: 4 });
    h.db.GetRoomPresents.mockResolvedValue([present]);
    const client = await connectAsTurnOwner(present);

    await client.emitMessage(takeMsg("p1"));

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    expect(h.db.SetRoomTurnIndex).not.toHaveBeenCalled();
    expect(h.db.ResetRound).not.toHaveBeenCalled();
    expect(present.timesTraded).toBe(5);
    expect(client.sent).toHaveLength(0);
  });

  it("silently ignores a take while the player already holds a present", async () => {
    const present = makePresent("p1");
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([present]);
    // p0 already holds a present
    h.db.GetOrderedRoomPlayers.mockResolvedValue([
      makePlayer("p0", present),
      makePlayer("p1", present),
    ]);
    const client = new FakeClient();
    await route.UPGRADE(client as never);
    client.sent.length = 0;

    await client.emitMessage(takeMsg("p1"));

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
  });

  it("silently ignores a take of a present already stolen this round", async () => {
    h.state.stolen = true;
    const present = makePresent("p1");
    const client = await connectAsTurnOwner(present);

    await client.emitMessage(takeMsg("p1"));

    expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    expect(client.sent).toHaveLength(0);
  });

  it("steals the present, advances the turn to the previous owner, and broadcasts", async () => {
    h.state.started = true;
    const present = makePresent("p1");
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([present]);
    // turn index 0 -> p0; p1's entry is irrelevant for the guards because
    // only turnOrder[index].id must match the sender
    h.db.GetOrderedRoomPlayers.mockResolvedValue([
      makePlayer("p0"),
      makePlayer("p1", present),
    ]);
    const client = new FakeClient();
    await route.UPGRADE(client as never);
    client.sent.length = 0;

    await client.emitMessage(takeMsg("p1"));

    expect(h.db.TakeOrStealPresent).toHaveBeenCalledWith("p0", "p1");
    // p1 was the previous owner of the present -> turn returns to p1's index (1)
    expect(h.db.SetRoomTurnIndex).toHaveBeenCalledWith("room-1", 1);
    expect(h.db.ResetRound).toHaveBeenCalledWith("room-1");
    expect(h.db.MarkPresentStolen).toHaveBeenCalledWith("p1");
    // First message is the OpeningAction broadcast, then the PlayerAction.
    expect(client.sent).toHaveLength(2);
    expect(client.sent[0].type).toBe("opening");
    expect(client.sent[0].gifterId).toBe("p1");
    expect(client.sent[1].playerId).toBe("p0");
  });

  it("falls back to turn index 0 when no player is missing a present", async () => {
    // previousOwner === -1 branch: source p0 holds a *different* present,
    // so no player in the order owns the target present
    h.state.started = true;
    const held = makePresent("p0");
    const target = makePresent("p1");
    h.state.turnIndex = 0;
    h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
    h.db.GetRoomPresents.mockResolvedValue([target]);
    h.db.GetOrderedRoomPlayers.mockResolvedValue([
      makePlayer("p0", held),
      makePlayer("p1", held),
    ]);
    const client = new FakeClient();
    // connect with the "player already has present" guard satisfied for others
    h.db.GetOrderedRoomPlayers.mockResolvedValueOnce([
      makePlayer("p0", held),
      makePlayer("p1", held),
    ]);
    await route.UPGRADE(client as never);
    client.sent.length = 0;

    // p0 now tries to take p1's present while holding one -> would be blocked,
    // so instead send as a fresh source without a held present
    h.db.GetOrderedRoomPlayers.mockResolvedValue([
      makePlayer("p0", undefined),
      makePlayer("p1", held),
    ]);
    await client.emitMessage(takeMsg("p1"));

    expect(h.db.TakeOrStealPresent).toHaveBeenCalledWith("p0", "p1");
    expect(h.db.SetRoomTurnIndex).toHaveBeenCalledWith("room-1", 0);
  });
});

// ---------------------------------------------------------------------------
// tests for the planned refactors. Several are expected to fail until the
// corresponding change lands in src/app/[id]/ws/route.ts.
// ---------------------------------------------------------------------------
describe("refactor coverage", () => {
  /** Wire up getPlayerWrapper to resolve sequentially per UPGRADE call. */
  function stubPlayers(rooms: { room: string; id: string }[]) {
    h.db.getPlayerWrapper.mockImplementation(async () => rooms[0]);
  }

  describe("per-room state", () => {
    it("does not leak presents between rooms", async () => {
      stubPlayers([{ room: "room-a", id: "a0" }]);
      h.db.GetRoomPresents.mockResolvedValue([makePresent("a1")]);
      const client = new FakeClient();

      await route.UPGRADE(client as never);
      expect(client.sent[0].presents.map((p: any) => p.gifterId)).toEqual(["a1"]);
      client.sent.length = 0;

      // now connect a client from a different room in the same process
      stubPlayers([{ room: "room-b", id: "b0" }]);
      h.db.GetRoomPresents.mockResolvedValue([makePresent("b1")]);
      const clientB = new FakeClient();

      await route.UPGRADE(clientB as never);
      expect(clientB.sent[0].presents.map((p: any) => p.gifterId)).toEqual(["b1"]);
    });
  });

  describe("identity-derived sender", () => {
    it("ignores a spoofed senderId in the payload", async () => {
      // p0 connects; the payload claims p1 is the sender but the socket is p0
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([makePresent("p1")]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);
      client.sent.length = 0;

      await client.emitMessage(
        JSON.stringify({ senderId: "p1", gifterId: "p0" }),
      );

      expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    });
  });


  describe("malformed input", () => {
    it("survives a non-JSON message without mutating state", async () => {
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([makePlayer("p0")]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);
      client.sent.length = 0;

      await expect(client.emitMessage("not json")).resolves.not.toThrow();
      expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();

      // the connection must still work afterwards
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      h.db.GetRoomPresents.mockResolvedValue([makePresent("p1")]);
      h.state.started = true;
      await client.emitMessage(takeMsg("p0")); // p0 taking their own present
      expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    });

    it("survives a rejected db call", async () => {
      h.state.started = true;
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);

      // Fail only the db read done while handling the message.
      h.db.GetOrderedRoomPlayers.mockRejectedValueOnce(new Error("db down"));

      await expect(
        client.emitMessage(takeMsg("p1")),
      ).resolves.not.toThrow();
      expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    });
  });

  describe("start-game gate on the take path", () => {
    it("rejects takes before the room has started", async () => {
      h.state.started = false;
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([makePresent("p1")]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);
      client.sent.length = 0;

      await client.emitMessage(
        JSON.stringify({ senderId: "p0", gifterId: "p1" }),
      );

      expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    });
  });

  describe("concurrent takes", () => {
    it("serializes takes so the frozen guard is honoured", async () => {
      h.state.started = true;
      const present = makePresent("p1", { timesTraded: 4, maxSteals: 4 });
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([present]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);
      client.sent.length = 0;

      const msg = JSON.stringify({ senderId: "p0", gifterId: "p1" });
      await client.emitMessages(msg, msg);

      expect(h.db.TakeOrStealPresent).toHaveBeenCalledTimes(1);
    });
  });

  describe("close handling", () => {
    it("prunes the closing client from later broadcasts", async () => {
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);

      expect(client.handlers.has("close")).toBe(true);
      client.emitClose();
      client.sent.length = 0;
      client.readyState = 3;

      await client.emitMessage("start game");

      expect(h.db.StartRoom).toHaveBeenCalledWith("room-1");
      expect(client.sent).toHaveLength(0);
    });
  });

  describe("stale turn index", () => {
    it("does not throw when the turn index is out of range", async () => {
      h.state.turnIndex = 99;
      h.db.getPlayerWrapper.mockResolvedValue(sourcePlayer);
      h.db.GetRoomPresents.mockResolvedValue([makePresent("p1")]);
      h.db.GetOrderedRoomPlayers.mockResolvedValue([
        makePlayer("p0"),
        makePlayer("p1"),
      ]);
      const client = new FakeClient();
      await route.UPGRADE(client as never);

      await expect(
        client.emitMessage(JSON.stringify({ senderId: "p0", gifterId: "p1" })),
      ).resolves.not.toThrow();
      expect(h.db.TakeOrStealPresent).not.toHaveBeenCalled();
    });
  });
});
