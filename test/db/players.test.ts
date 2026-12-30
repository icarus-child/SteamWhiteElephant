import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DBURL,
  firstRequest,
  jsonFetch,
  jsonResponse,
  lastRequest,
  setFetchImpl,
} from "./fetch";
import type { Present } from "@/types/present";

function samplePresent(): Present {
  return {
    gifterId: "gifter-1",
    giftName: "bundle",
    items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
    timesTraded: 3,
    maxSteals: 9,
  };
}

function samplePlayer(id: string, roomId = "room-1") {
  return { playerId: id, presentId: "p-" + id, roomId, name: "name-" + id };
}

/**
 * Some getters chain a second request (`GetPlayer` fetches the player, then
 * their present), so the endpoint under test is not always the last one. This
 * stub dispatches on the request path instead of call order.
 */
function fetchByPath(routes: Record<string, unknown>, status = 200) {
  setFetchImpl((url: unknown) => {
    const path = new URL(url as string).pathname.slice(1);
    return jsonResponse(routes[path], status);
  });
}

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CreatePlayer", () => {
  it("posts the player's identity and resolves true on 200", async () => {
    setFetchImpl(jsonFetch({ error: null }));
    const { CreatePlayer } = await import("@/db/players");

    const player = {
      id: "player-1",
      name: "alice",
      room: "room-1",
      present: undefined,
    };
    await expect(CreatePlayer(player)).resolves.toBe(true);

    const req = lastRequest();
    expect(req.url.toString()).toBe(DEFAULT_DBURL + "player/");
    expect(req.init.method).toBe("POST");
    expect(JSON.parse(req.init.body as string)).toEqual({
      roomId: "room-1",
      playerId: "player-1",
      name: "alice",
    });
  });

  it("resolves false when the backend rejects the player", async () => {
    setFetchImpl(jsonFetch({ error: "taken" }, 400));
    const { CreatePlayer } = await import("@/db/players");

    await expect(
      CreatePlayer({ id: "p", name: "n", room: "r", present: undefined }),
    ).resolves.toBe(false);
  });
});

describe("GetPlayer", () => {
  it("returns the player with their present attached", async () => {
    fetchByPath({
      player: { error: null, name: "alice", roomId: "room-1", playerId: "player-1", presentId: "p" },
      "player-present": { error: null, present: samplePresent() },
    });
    const { GetPlayer } = await import("@/db/players");

    expect(await GetPlayer("player-1")).toEqual({
      id: "player-1",
      name: "alice",
      room: "room-1",
      present: {
        gifterId: "gifter-1",
        giftName: "bundle",
        items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
        timesTraded: 0,
        maxSteals: 4,
      },
    });
    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + "player?id=player-1",
    );
  });

  it("leaves present undefined when the backend reports an error", async () => {
    setFetchImpl(jsonFetch({ name: null, room: null, error: "no such player" }));
    const { GetPlayer } = await import("@/db/players");

    expect(await GetPlayer("player-1")).toBeUndefined();
  });

  it("returns undefined when the body is not JSON", async () => {
    setFetchImpl(jsonFetch(undefined));
    const { GetPlayer } = await import("@/db/players");

    expect(await GetPlayer("player-1")).toBeUndefined();
  });
});

describe("GetRoomPlayers / GetOrderedRoomPlayers", () => {
  const getters = [
    ["room-players", "GetRoomPlayers"],
    ["room-ordered-players", "GetOrderedRoomPlayers"],
  ] as const;

  it.each(getters)("%s maps every player and fetches their present", async (endpoint, fn) => {
    fetchByPath({
      [endpoint]: { error: null, players: [samplePlayer("a")] },
      "player-present": { error: null, present: samplePresent() },
    });
    const db = await import("@/db/players");

    expect(await db[fn]("room-1")).toEqual([
      {
        id: "a",
        name: "name-a",
        room: "room-1",
        present: {
          gifterId: "gifter-1",
          giftName: "bundle",
          items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
          timesTraded: 0,
          maxSteals: 4,
        },
      },
    ]);
    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + endpoint + "?id=room-1",
    );
  });

  it.each(getters)("%s returns an empty list on a backend error", async (endpoint, fn) => {
    setFetchImpl(jsonFetch({ error: "boom", players: [samplePlayer("a")] }));
    const db = await import("@/db/players");

    expect(await db[fn]("room-1")).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith("boom");
  });

  it.each(getters)("%s returns an empty list when the body is not JSON", async (_endpoint, fn) => {
    setFetchImpl(jsonFetch(undefined));
    const db = await import("@/db/players");

    expect(await db[fn]("room-1")).toEqual([]);
  });

  it.each(getters)("%s tolerates a missing present", async (endpoint, fn) => {
    fetchByPath({
      [endpoint]: { error: null, players: [samplePlayer("a")] },
      "player-present": { error: null, present: null },
    });
    const db = await import("@/db/players");

    const [player] = await db[fn]("room-1");
    expect(player.present).toBeUndefined();
  });
});

describe("TakeOrStealPresent", () => {
  it("posts the player and present ids", async () => {
    setFetchImpl(jsonFetch({ error: null }));
    const { TakeOrStealPresent } = await import("@/db/players");

    await expect(TakeOrStealPresent("a", "b")).resolves.toBe(true);
    const req = lastRequest();
    expect(req.url.toString()).toBe(
      DEFAULT_DBURL + "take-or-steal-present",
    );
    expect(req.init.method).toBe("POST");
    expect(JSON.parse(req.init.body as string)).toEqual({
      playerId: "a",
      presentId: "b",
    });
  });

  it("resolves false when the backend refuses the move", async () => {
    setFetchImpl(jsonFetch({ error: "not your turn" }, 400));
    const { TakeOrStealPresent } = await import("@/db/players");

    await expect(TakeOrStealPresent("a", "b")).resolves.toBe(false);
  });
});

describe("RemovePlayerFromRoom", () => {
  it("POSTs to remove-player with playerId and resolves true on 200", async () => {
    setFetchImpl(jsonFetch({ error: null }));
    const { RemovePlayerFromRoom } = await import("@/db/players");

    await expect(RemovePlayerFromRoom("player-1")).resolves.toBe(true);
    const req = lastRequest();
    expect(req.url.toString()).toBe(DEFAULT_DBURL + "remove-player");
    expect(req.init.method).toBe("POST");
    expect(JSON.parse(req.init.body as string)).toEqual({ playerId: "player-1" });
  });

  it("resolves false when the backend returns non-200", async () => {
    setFetchImpl(jsonFetch({ error: "not found" }, 404));
    const { RemovePlayerFromRoom } = await import("@/db/players");

    await expect(RemovePlayerFromRoom("missing")).resolves.toBe(false);
  });
});

describe("SetAsHost", () => {
  it("POSTs to set-as-host with playerId and resolves true on 200", async () => {
    setFetchImpl(jsonFetch({ error: null }));
    const { SetAsHost } = await import("@/db/players");

    await expect(SetAsHost("player-2")).resolves.toBe(true);
    const req = lastRequest();
    expect(req.url.toString()).toBe(DEFAULT_DBURL + "set-as-host");
    expect(req.init.method).toBe("POST");
    expect(JSON.parse(req.init.body as string)).toEqual({ playerId: "player-2" });
  });

  it("resolves false when the backend returns non-200", async () => {
    setFetchImpl(jsonFetch({ error: "forbidden" }, 403));
    const { SetAsHost } = await import("@/db/players");

    await expect(SetAsHost("player-2")).resolves.toBe(false);
  });
});
