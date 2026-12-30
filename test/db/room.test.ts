import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DBURL,
  firstRequest,
  jsonFetch,
  lastRequest,
  setFetchImpl,
} from "./fetch";

/**
 * Stub for the `fetch` calls `db/room` makes, dispatched on the request path.
 */
function fetchByPath(routes: Record<string, unknown>, status = 200) {
  setFetchImpl((url: unknown) => {
    const path = new URL(url as string).pathname.slice(1);
    if (!(path in routes)) {
      throw new Error("unexpected fetch to /" + path);
    }
    return routes[path] instanceof Response
      ? routes[path]
      : jsonRoute(routes[path], status);
  });
}

function jsonRoute(body: unknown, status: number) {
  return body === undefined
    ? new Response("not json", { status })
    : Response.json(body, { status });
}

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("RoomExists", () => {
  it("GETs the existence endpoint and resolves the boolean", async () => {
    fetchByPath({ "room-exists": { exists: true, error: null } });
    const { RoomExists } = await import("@/db/room");

    await expect(RoomExists("room-1")).resolves.toBe(true);
    const req = firstRequest();
    expect(req.url.toString()).toBe(
      DEFAULT_DBURL + "room-exists?id=room-1",
    );
    expect(req.init.method).toBe("GET");
  });

  it("resolves undefined when the backend reports an error", async () => {
    fetchByPath({ "room-exists": { exists: false, error: "no room" } });
    const { RoomExists } = await import("@/db/room");

    await expect(RoomExists("room-1")).resolves.toBeUndefined();
  });

  it("resolves undefined when the body is not JSON", async () => {
    fetchByPath({ "room-exists": undefined });
    const { RoomExists } = await import("@/db/room");

    await expect(RoomExists("room-1")).resolves.toBeUndefined();
  });
});

describe("IsRoomStarted", () => {
  it("GETs the started endpoint and resolves the boolean", async () => {
    fetchByPath({ "room-started": { started: true, error: null } });
    const { IsRoomStarted } = await import("@/db/room");

    await expect(IsRoomStarted("room-1")).resolves.toBe(true);
    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + "room-started?id=room-1",
    );
  });

  it("resolves undefined when the backend reports an error", async () => {
    fetchByPath({ "room-started": { started: false, error: "no room" } });
    const { IsRoomStarted } = await import("@/db/room");

    await expect(IsRoomStarted("room-1")).resolves.toBeUndefined();
  });

  it("resolves undefined when the body is not JSON", async () => {
    fetchByPath({ "room-started": undefined });
    const { IsRoomStarted } = await import("@/db/room");

    await expect(IsRoomStarted("room-1")).resolves.toBeUndefined();
  });
});

describe("StartRoom", () => {
  it("POSTs to the start endpoint and resolves true on 200", async () => {
    fetchByPath({ "start-room": { error: null } });
    const { StartRoom } = await import("@/db/room");

    await expect(StartRoom("room-1")).resolves.toBe(true);
    const req = lastRequest();
    expect(req.url.toString()).toBe(DEFAULT_DBURL + "start-room?id=room-1");
    expect(req.init.method).toBe("POST");
  });

  it("resolves false when the backend refuses to start the room", async () => {
    fetchByPath({ "start-room": { error: "not the host" } }, 400);
    const { StartRoom } = await import("@/db/room");

    await expect(StartRoom("room-1")).resolves.toBe(false);
  });
});

describe("GetRoomTurnIndex", () => {
  it("GETs the turn index and returns it", async () => {
    fetchByPath({ "room-turn-index": { index: 2, error: null } });
    const { GetRoomTurnIndex } = await import("@/db/room");

    await expect(GetRoomTurnIndex("room-1")).resolves.toBe(2);
    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + "room-turn-index?id=room-1",
    );
  });

  it("falls back to 0 when the backend reports an error", async () => {
    fetchByPath({ "room-turn-index": { index: 2, error: "no room" } });
    const { GetRoomTurnIndex } = await import("@/db/room");

    await expect(GetRoomTurnIndex("room-1")).resolves.toBe(0);
    expect(errorSpy).toHaveBeenCalledWith("error from turn index: no room");
  });

  it("falls back to 0 when the body is not JSON", async () => {
    fetchByPath({ "room-turn-index": undefined });
    const { GetRoomTurnIndex } = await import("@/db/room");

    await expect(GetRoomTurnIndex("room-1")).resolves.toBe(0);
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe("SetRoomTurnIndex", () => {
  it("POSTs the new index and resolves true on 200", async () => {
    fetchByPath({ "room-turn-index": { error: null } });
    const { SetRoomTurnIndex } = await import("@/db/room");

    await expect(SetRoomTurnIndex("room-1", 3)).resolves.toBe(true);
    const req = lastRequest();
    expect(req.url.toString()).toBe(
      DEFAULT_DBURL + "room-turn-index?id=room-1",
    );
    expect(req.init.method).toBe("POST");
    expect(JSON.parse(req.init.body as string)).toEqual({ index: 3 });
  });

  it("resolves false when the backend refuses the write", async () => {
    fetchByPath({ "room-turn-index": { error: "not your turn" } }, 400);
    const { SetRoomTurnIndex } = await import("@/db/room");

    await expect(SetRoomTurnIndex("room-1", 3)).resolves.toBe(false);
  });
});

describe("RandomizePlayerOrder", () => {
  it("POSTs to the randomize endpoint and resolves true on 200", async () => {
    fetchByPath({ "randomize-player-order": { error: null } });
    const { RandomizePlayerOrder } = await import("@/db/room");

    await expect(RandomizePlayerOrder("room-1")).resolves.toBe(true);
    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + "randomize-player-order?id=room-1",
    );
  });

  it("resolves false when the backend refuses", async () => {
    fetchByPath({ "randomize-player-order": { error: "no room" } }, 400);
    const { RandomizePlayerOrder } = await import("@/db/room");

    await expect(RandomizePlayerOrder("room-1")).resolves.toBe(false);
  });
});

describe("DeleteRoom", () => {
  it("POSTs to delete-room with room id as query param and resolves true on 200", async () => {
    fetchByPath({ "delete-room": { error: null } });
    const { DeleteRoom } = await import("@/db/room");

    await expect(DeleteRoom("room-1")).resolves.toBe(true);
    const req = firstRequest();
    expect(req.url.toString()).toBe(DEFAULT_DBURL + "delete-room?id=room-1");
    expect(req.init.method).toBe("POST");
  });

  it("resolves false when the backend returns non-200", async () => {
    fetchByPath({ "delete-room": { error: "not found" } }, 404);
    const { DeleteRoom } = await import("@/db/room");

    await expect(DeleteRoom("missing-room")).resolves.toBe(false);
  });
});
