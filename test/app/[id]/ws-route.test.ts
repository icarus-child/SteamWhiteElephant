import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DismissAction, type PlayerAction } from "@/actions/player_actions";
import type { Player } from "@/types/player";

// ── Mocks for server-side DB and session modules ──────────────────────────────

const mockGetOrderedRoomPlayers = vi.fn<() => Promise<Player[]>>();
const mockRemovePlayerFromRoom = vi.fn<(playerId: string) => Promise<boolean>>();
const mockSetAsHost = vi.fn<(playerId: string) => Promise<boolean>>();
const mockDeleteRoom = vi.fn<(roomId: string) => Promise<boolean>>();
const mockGetPlayerWrapper = vi.fn<
  () => Promise<{ id: string; name: string; room: string; present: undefined } | undefined>
>();
const mockGetRoomPresents = vi.fn<() => Promise<never[]>>();
const mockGetRoomTurnIndex = vi.fn<() => Promise<number>>();
const mockIsRoomStarted = vi.fn<() => Promise<boolean>>();
const mockStartRoom = vi.fn<(roomId: string) => Promise<boolean>>();
const mockRandomizePlayerOrder = vi.fn<(roomId: string) => Promise<boolean>>();

vi.mock("@/db/players", () => ({
  GetOrderedRoomPlayers: mockGetOrderedRoomPlayers,
  RemovePlayerFromRoom: mockRemovePlayerFromRoom,
  SetAsHost: mockSetAsHost,
  TakeOrStealPresent: vi.fn(),
}));

vi.mock("@/db/room", () => ({
  DeleteRoom: mockDeleteRoom,
  GetRoomTurnIndex: mockGetRoomTurnIndex,
  IsRoomStarted: mockIsRoomStarted,
  StartRoom: mockStartRoom,
  RandomizePlayerOrder: mockRandomizePlayerOrder,
}));

vi.mock("@/db/present", () => ({
  GetPresentStolenThisRound: vi.fn(),
  GetRoomPresents: mockGetRoomPresents,
  MarkPresentStolen: vi.fn(),
  ResetRound: vi.fn(),
}));

vi.mock("@/actions/fetch_player", () => ({
  getPlayerWrapper: mockGetPlayerWrapper,
}));

vi.mock("server-only", () => ({}));

// ── Fake server-side WebSocket (ws package style) ─────────────────────────────

type Handler = (...args: unknown[]) => void;

class FakeServerWS {
  readyState = 1; // OPEN
  readonly OPEN = 1;
  private handlers = new Map<string, Handler[]>();
  readonly sent: string[] = [];
  closed = false;

  on(event: string, handler: Handler): void {
    const list = this.handlers.get(event) ?? [];
    list.push(handler);
    this.handlers.set(event, list);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3; // CLOSED
    this.emit("close");
  }

  emit(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(event) ?? []) {
      handler(...args);
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function player(id: string): Player {
  return { id, name: "name-" + id, present: undefined };
}

let UPGRADE: typeof import("@/app/[id]/ws/route").UPGRADE;
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.clearAllMocks();
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

  // Default stubs
  mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
  mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2"), player("p3")]);
  mockRemovePlayerFromRoom.mockResolvedValue(true);
  mockSetAsHost.mockResolvedValue(true);
  mockDeleteRoom.mockResolvedValue(true);
  mockGetRoomPresents.mockResolvedValue([]);
  mockGetRoomTurnIndex.mockResolvedValue(0);
  mockIsRoomStarted.mockResolvedValue(false);
  mockStartRoom.mockResolvedValue(true);
  mockRandomizePlayerOrder.mockResolvedValue(true);

  UPGRADE = (await import("@/app/[id]/ws/route")).UPGRADE;
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Set up UPGRADE and return the fake socket so we can send messages to handleMessage. */
async function connectSocket(): Promise<FakeServerWS> {
  const ws = new FakeServerWS();
  await UPGRADE(ws as any);
  return ws;
}

/** Extract parsed broadcast payloads from a socket's sent array. */
function parseBroadcasts(ws: FakeServerWS): PlayerAction[] {
  return ws.sent.map((raw) => JSON.parse(raw) as PlayerAction);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("lobby control: leave", () => {
  it("host leaving deletes the room and broadcasts empty player list", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();
    const initialSentCount = ws.sent.length;

    // Simulate receiving "leave" from the host
    ws.emit("message", "leave");

    // Allow async handler to resolve
    await new Promise((r) => setTimeout(r, 10));

    expect(mockDeleteRoom).toHaveBeenCalledWith("room-1");
    expect(mockRemovePlayerFromRoom).not.toHaveBeenCalled();

    const broadcasts = parseBroadcasts(ws).slice(initialSentCount);
    expect(broadcasts.length).toBeGreaterThanOrEqual(1);
    const last = broadcasts[broadcasts.length - 1]!;
    expect(last.players).toEqual([]);
    expect(last.gameStarted).toBe(false);
  });

  it("non-host leaving removes them from the room and closes their socket", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "p2", name: "p2", room: "room-1", present: undefined });

    const ws = await connectSocket();
    const initialSentCount = ws.sent.length;

    ws.emit("message", "leave");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockRemovePlayerFromRoom).toHaveBeenCalledWith("p2");
    expect(mockDeleteRoom).not.toHaveBeenCalled();
    expect(ws.closed).toBe(true);
  });
});

describe("lobby control: kick", () => {
  it("host can kick a target player", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2"), player("p3")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();
    const initialSentCount = ws.sent.length;

    ws.emit("message", "kick:p2");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockRemovePlayerFromRoom).toHaveBeenCalledWith("p2");
    expect(mockDeleteRoom).not.toHaveBeenCalled();
  });

  it("non-host cannot kick (logs error, no db call)", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "p2", name: "p2", room: "room-1", present: undefined });

    const ws = await connectSocket();

    ws.emit("message", "kick:p3");
    await new Promise((r) => setTimeout(r, 10));

    expect(errorSpy).toHaveBeenCalledWith("non-host attempted to kick a player");
    expect(mockRemovePlayerFromRoom).not.toHaveBeenCalled();
  });

  it("self-kick is silently ignored", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();

    ws.emit("message", "kick:host-1");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockRemovePlayerFromRoom).not.toHaveBeenCalled();
  });
});

describe("lobby control: makehost", () => {
  it("host can transfer host to another player", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2"), player("p3")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();
    const initialSentCount = ws.sent.length;

    ws.emit("message", "makehost:p2");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockSetAsHost).toHaveBeenCalledWith("p2");
    expect(mockRemovePlayerFromRoom).not.toHaveBeenCalled();
  });

  it("non-host cannot transfer host (logs error, no db call)", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "p2", name: "p2", room: "room-1", present: undefined });

    const ws = await connectSocket();

    ws.emit("message", "makehost:p3");
    await new Promise((r) => setTimeout(r, 10));

    expect(errorSpy).toHaveBeenCalledWith("non-host attempted to make a new host");
    expect(mockSetAsHost).not.toHaveBeenCalled();
  });

  it("self-transfer is silently ignored", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();

    ws.emit("message", "makehost:host-1");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockSetAsHost).not.toHaveBeenCalled();
  });
});

// ── Edge cases ────────────────────────────────────────────────────────────────

describe("unauthenticated client", () => {
  it("rejects connection when getPlayerWrapper returns undefined", async () => {
    mockGetPlayerWrapper.mockResolvedValue(undefined);

    const ws = new FakeServerWS();
    await UPGRADE(ws as any);

    expect(errorSpy).toHaveBeenCalledWith(
      "Recieved a join request from a player that does not exist",
    );
    // No broadcasts were sent — the socket was never registered
    expect(ws.sent).toHaveLength(0);
  });
});

describe("empty room (sole player leaves)", () => {
  it("host alone in room deletes the room and broadcasts empty list", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();
    const initialSentCount = ws.sent.length;

    ws.emit("message", "leave");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockDeleteRoom).toHaveBeenCalledWith("room-1");
    expect(mockRemovePlayerFromRoom).not.toHaveBeenCalled();

    const broadcasts = parseBroadcasts(ws).slice(initialSentCount);
    expect(broadcasts.length).toBeGreaterThanOrEqual(1);
    const last = broadcasts[broadcasts.length - 1]!;
    expect(last.players).toEqual([]);
  });
});

describe("kick target not in room", () => {
  it("still calls RemovePlayerFromRoom (backend handles missing player)", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();

    ws.emit("message", "kick:nonexistent");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockRemovePlayerFromRoom).toHaveBeenCalledWith("nonexistent");
  });
});

describe("malformed / non-control message", () => {
  it("logs error but does not crash the connection", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });

    const ws = await connectSocket();

    ws.emit("message", "not-a-control-or-json-message");
    await new Promise((r) => setTimeout(r, 10));

    // The outer try/catch in the enqueue wrapper logs the error
    expect(errorSpy).toHaveBeenCalled();
    // Socket is still usable (not closed)
    expect(ws.closed).toBe(false);
  });
});

describe('"start game" when already started', () => {
  it("is a no-op (does not call StartRoom again)", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
    mockIsRoomStarted.mockResolvedValue(true);

    const ws = await connectSocket();

    ws.emit("message", "start game");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockStartRoom).not.toHaveBeenCalled();
    expect(mockRandomizePlayerOrder).not.toHaveBeenCalled();
  });

  it("starts the game when not yet started", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
    mockIsRoomStarted.mockResolvedValue(false);

    const ws = await connectSocket();

    ws.emit("message", "start game");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockStartRoom).toHaveBeenCalledWith("room-1");
    expect(mockRandomizePlayerOrder).toHaveBeenCalledWith("room-1");
  });
});

describe("in-game action before game started", () => {
  it("logs error and does not process the take", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
    mockIsRoomStarted.mockResolvedValue(false);

    const ws = await connectSocket();

    const takeAction = JSON.stringify({ senderId: "host-1", gifterId: "p2" });
    ws.emit("message", takeAction);
    await new Promise((r) => setTimeout(r, 10));

    expect(errorSpy).toHaveBeenCalledWith("client attempted a take before the game started");
  });
});

// ── Dismiss flow ──────────────────────────────────────────────────────────────

describe("dismiss message", () => {
  it("broadcasts a DismissAction to all clients when a client sends 'dismiss'", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2"), player("p3")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
    mockIsRoomStarted.mockResolvedValue(true);

    const ws1 = await connectSocket();

    ws1.emit("message", "dismiss");
    await new Promise((r) => setTimeout(r, 10));

    // The server broadcasts back to the same client. Filter out the raw
    // "dismiss" string the client sent and look for JSON with type:"dismiss".
    const dismissMessages = ws1.sent.filter((raw) => {
      if (raw === "dismiss") return false;
      try {
        const parsed = JSON.parse(raw);
        return parsed?.type === "dismiss";
      } catch {
        return false;
      }
    });
    expect(dismissMessages.length).toBeGreaterThanOrEqual(1);
  });

  it("sends a valid DismissAction payload with type 'dismiss'", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
    mockIsRoomStarted.mockResolvedValue(true);

    const ws = await connectSocket();
    ws.emit("message", "dismiss");
    await new Promise((r) => setTimeout(r, 10));

    const dismissPayloads = ws.sent
      .filter((raw) => { try { return JSON.parse(raw)?.type === "dismiss"; } catch { return false; } })
      .map((raw) => JSON.parse(raw));
    expect(dismissPayloads.length).toBeGreaterThanOrEqual(1);
    const payload = dismissPayloads[0];
    expect(payload.type).toBe("dismiss");
  });

  it("handles dismiss when the game is not started", async () => {
    mockGetOrderedRoomPlayers.mockResolvedValue([player("host-1"), player("p2")]);
    mockGetPlayerWrapper.mockResolvedValue({ id: "host-1", name: "host", room: "room-1", present: undefined });
    mockIsRoomStarted.mockResolvedValue(false);

    const ws = await connectSocket();
    ws.emit("message", "dismiss");
    await new Promise((r) => setTimeout(r, 10));

    // Should not crash on a dismiss when game hasn't started.
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining("dismiss"));
  });
});