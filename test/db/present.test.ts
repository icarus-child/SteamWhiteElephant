import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DBURL,
  firstRequest,
  jsonFetch,
  lastRequest,
  setFetchImpl,
} from "./fetch";
import type { Present } from "@/types/present";

function samplePresent(): Present {
  return {
    gifterId: "gifter-1",
    giftName: "bundle",
    items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
    timesTraded: 7,
    maxSteals: 99,
  };
}

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CreatePresent", () => {
  it("posts the texture and then the present, resolving true", async () => {
    const present = samplePresent();
    const texture = new Blob(["png"]);
    setFetchImpl(jsonFetch({ error: null }));
    const { CreatePresent } = await import("@/db/present");

    await expect(
      CreatePresent({ ...present, texture }, "player-1"),
    ).resolves.toBe(true);

    const tex = firstRequest();
    expect(tex.url.toString()).toBe(DEFAULT_DBURL + "texture/");
    expect(tex.init.method).toBe("POST");
    expect(tex.init.body).toBe(texture);
    expect((tex.init.headers as Record<string, string>)[
      "X-Player-ID"
    ]).toBe("player-1");

    const pres = lastRequest();
    expect(pres.url.toString()).toBe(DEFAULT_DBURL + "present/");
    expect(pres.init.method).toBe("POST");
    expect(JSON.parse(pres.init.body as string)).toEqual({
      gifterId: "player-1",
      items: present.items,
      giftName: present.giftName,
    });
  });

  it("returns false when the texture upload fails without posting the present", async () => {
    setFetchImpl(jsonFetch({ error: "nope" }, 400));
    const { CreatePresent } = await import("@/db/present");

    await expect(
      CreatePresent({ ...samplePresent(), texture: new Blob(["png"]) }, "p"),
    ).resolves.toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("returns false when the present record is rejected", async () => {
    let calls = 0;
    setFetchImpl(() => {
      calls++;
      return calls === 1
        ? jsonFetch({ error: null })()
        : jsonFetch({ error: "bad" }, 400)();
    });
    const { CreatePresent } = await import("@/db/present");

    await expect(
      CreatePresent({ ...samplePresent(), texture: new Blob(["png"]) }, "p"),
    ).resolves.toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("GetPlayerPresent", () => {
  it("requests the present for the given player", async () => {
    setFetchImpl(jsonFetch({ error: null, present: null }));
    const { GetPlayerPresent } = await import("@/db/present");

    expect(await GetPlayerPresent("player-1")).toBeNull();
    const req = lastRequest();
    expect(req.url.toString()).toBe(
      DEFAULT_DBURL + "player-present?id=player-1",
    );
    expect(req.init.method).toBe("GET");
  });

  it("returns null when the backend reports an error", async () => {
    setFetchImpl(jsonFetch({ error: "no such player", present: null }));
    const { GetPlayerPresent } = await import("@/db/present");

    expect(await GetPlayerPresent("player-1")).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith("no such player");
  });

  it("returns null when the body is not JSON", async () => {
    setFetchImpl(jsonFetch(undefined));
    const { GetPlayerPresent } = await import("@/db/present");

    expect(await GetPlayerPresent("player-1")).toBeNull();
  });

  it("returns null when the present key is absent from the body", async () => {
    setFetchImpl(jsonFetch({ error: null }));
    const { GetPlayerPresent } = await import("@/db/present");

    expect(await GetPlayerPresent("player-1")).toBeNull();
  });

  it("normalises the trading fields for a freshly fetched present", async () => {
    setFetchImpl(jsonFetch({ error: null, present: samplePresent() }));
    const { GetPlayerPresent } = await import("@/db/present");

    expect(await GetPlayerPresent("player-1")).toEqual({
      gifterId: "gifter-1",
      giftName: "bundle",
      items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
      timesTraded: 0,
      maxSteals: 4,
    });
  });
});

describe("GetRoomPresents", () => {
  it("returns the room's presents with normalised trading fields", async () => {
    setFetchImpl(jsonFetch({ error: null, presents: [samplePresent()] }));
    const { GetRoomPresents } = await import("@/db/present");

    const presents = await GetRoomPresents("room-1");
    expect(presents).toHaveLength(1);
    expect(presents[0]).toEqual({
      gifterId: "gifter-1",
      giftName: "bundle",
      items: [{ name: "TF2", gameId: 440, tags: ["fps"] }],
      timesTraded: 0,
      maxSteals: 4,
    });
    expect(lastRequest().url.toString()).toBe(
      DEFAULT_DBURL + "room-presents?id=room-1",
    );
  });

  it("returns an empty list when the backend reports an error", async () => {
    setFetchImpl(jsonFetch({ error: "boom", presents: [] }));
    const { GetRoomPresents } = await import("@/db/present");

    expect(await GetRoomPresents("room-1")).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith("boom");
  });

  it("returns an empty list when the body is not JSON", async () => {
    setFetchImpl(jsonFetch(undefined));
    const { GetRoomPresents } = await import("@/db/present");

    expect(await GetRoomPresents("room-1")).toEqual([]);
  });
});

describe("ResetRound / MarkPresentStolen", () => {
  it.each([
    ["reset-round", "ResetRound"],
    ["mark-present-stolen", "MarkPresentStolen"],
  ] as const)("%s posts and resolves undefined on success", async (endpoint, fn) => {
    setFetchImpl(jsonFetch({ error: null }));
    const db = await import("@/db/present");

    await expect(db[fn]("room-1")).resolves.toBeUndefined();
    const req = lastRequest();
    expect(req.url.toString()).toBe(DEFAULT_DBURL + endpoint + "?id=room-1");
    expect(req.init.method).toBe("POST");
  });

  it.each([
    ["reset-round", "ResetRound"],
    ["mark-present-stolen", "MarkPresentStolen"],
  ] as const)("logs the backend error for %s", async (endpoint, fn) => {
    setFetchImpl(jsonFetch({ error: "not started" }));
    const db = await import("@/db/present");

    await db[fn]("room-1");
    expect(errorSpy).toHaveBeenCalledWith("not started");
  });

  it.each([
    ["reset-round", "ResetRound"],
    ["mark-present-stolen", "MarkPresentStolen"],
  ] as const)("swallows an unparseable body for %s", async (endpoint, fn) => {
    setFetchImpl(jsonFetch(undefined));
    const db = await import("@/db/present");

    await expect(db[fn]("room-1")).resolves.toBeUndefined();
  });
});

describe("GetPresentStolenThisRound", () => {
  it("returns the opened flag", async () => {
    setFetchImpl(jsonFetch({ error: null, opened: true }));
    const { GetPresentStolenThisRound } = await import("@/db/present");

    expect(await GetPresentStolenThisRound("room-1")).toBe(true);
    expect(lastRequest().url.toString()).toBe(
      DEFAULT_DBURL + "present-stolen-this-round?id=room-1",
    );
  });

  it("returns false when the backend reports an error", async () => {
    setFetchImpl(jsonFetch({ error: "gone", opened: true }));
    const { GetPresentStolenThisRound } = await import("@/db/present");

    expect(await GetPresentStolenThisRound("room-1")).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith("gone");
  });

  it("returns false when the body is not JSON", async () => {
    setFetchImpl(jsonFetch(undefined));
    const { GetPresentStolenThisRound } = await import("@/db/present");

    expect(await GetPresentStolenThisRound("room-1")).toBe(false);
  });
});