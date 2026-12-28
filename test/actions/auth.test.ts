import { describe, it, expect, vi, beforeEach } from "vitest";
import { signup, createPresent } from "@/actions/auth";
import { Inputs } from "@/app/signup/components/form";
import { CreatePlayer } from "@/db/players";
import { CreatePresent } from "@/db/present";
import { GetSteamGameInfo, ParseGameId } from "@/actions/steam";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/db/players", () => ({ CreatePlayer: vi.fn(), GetPlayer: vi.fn() }));
vi.mock("@/db/present", () => ({ CreatePresent: vi.fn() }));
vi.mock("@/actions/steam", () => ({
  ParseGameId: vi.fn(),
  GetSteamGameInfo: vi.fn(),
}));

vi.stubGlobal("crypto", { randomUUID: vi.fn() });

const cookieStore = {
  set: vi.fn(),
  get: vi.fn(),
};

function makeInputs(overrides: Partial<Inputs> = {}): Inputs {
  return {
    name: "Alice",
    room: "room-1",
    games: ["730"],
    giftName: "Happy Holidays",
    texture: new Blob(["png-bytes"], { type: "image/png" }),
    ...overrides,
  };
}

/** Set up all downstream mocks for the happy path. */
function mockHappyPath() {
  vi.mocked(CreatePlayer).mockResolvedValue(true);
  vi.mocked(CreatePresent).mockResolvedValue(true);
  vi.mocked(ParseGameId).mockResolvedValue(730);
  vi.mocked(GetSteamGameInfo).mockResolvedValue({
    name: "Counter-Strike",
    tags: ["FPS"],
    gameId: 730,
    ok: true,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
});

describe("signup validation", () => {
  it("returns errors when name is null", async () => {
    const errors = await signup(makeInputs({ name: null }));
    expect(errors).toContain("Name not found");
    expect(CreatePlayer).not.toHaveBeenCalled();
  });

  it("returns an error when name is empty", async () => {
    const errors = await signup(makeInputs({ name: "" }));
    expect(errors).toContain("Name cannot be empty");
  });

  it("returns an error when games list is empty", async () => {
    const errors = await signup(makeInputs({ games: [] }));
    expect(errors).toContain("Game ID cannot be empty");
  });

  it("returns errors when room is null or empty", async () => {
    expect(await signup(makeInputs({ room: null }))).toContain(
      "Room ID not found",
    );
    expect(await signup(makeInputs({ room: "" }))).toContain(
      "Room ID cannot be empty",
    );
  });

  it("returns errors when giftName is null, empty, or too long", async () => {
    expect(await signup(makeInputs({ giftName: null }))).toContain(
      "Custom Name not found",
    );
    expect(await signup(makeInputs({ giftName: "" }))).toContain(
      "Custom Name cannot be empty",
    );
    expect(
      await signup(makeInputs({ giftName: "x".repeat(26) })),
    ).toContain("Custom Name cannot be longer than 25 characters");
  });

  it("accepts a giftName of exactly 25 characters", async () => {
    mockHappyPath();
    await signup(makeInputs({ giftName: "x".repeat(25) }));
    expect(redirect).toHaveBeenCalled();
  });

  it("returns an error when texture is null", async () => {
    const errors = await signup(makeInputs({ texture: null }));
    expect(errors).toContain("No drawing on present");
  });

  it("collects multiple validation errors at once", async () => {
    const errors = await signup(
      makeInputs({ name: null, room: null, games: [], texture: null }),
    );
    expect(errors).toHaveLength(4);
  });
});

describe("signup game resolution", () => {
  it("reports an error when ParseGameId returns null", async () => {
    vi.mocked(ParseGameId).mockResolvedValue(null);
    const errors = await signup(makeInputs());
    expect(errors).toContain("Game URL 0 is invalid");
    expect(CreatePlayer).not.toHaveBeenCalled();
  });

  it("reports an error when the game info lookup fails", async () => {
    vi.mocked(ParseGameId).mockResolvedValue(730);
    vi.mocked(GetSteamGameInfo).mockResolvedValue({
      name: "",
      tags: [],
      gameId: NaN,
      ok: false,
    });
    const errors = await signup(makeInputs());
    expect(errors).toContain("Could not find game 0");
    expect(CreatePlayer).not.toHaveBeenCalled();
  });

  it("reports an error when the game name is empty even if ok", async () => {
    vi.mocked(ParseGameId).mockResolvedValue(730);
    vi.mocked(GetSteamGameInfo).mockResolvedValue({
      name: "",
      tags: [],
      gameId: 730,
      ok: true,
    });
    const errors = await signup(makeInputs());
    expect(errors).toContain("Could not find game 0");
  });
});

describe("signup persistence", () => {
  it("reports an error and stops when CreatePlayer fails", async () => {
    mockHappyPath();
    vi.mocked(CreatePlayer).mockResolvedValue(false);
    const errors = await signup(makeInputs());
    expect(errors).toContain("Internal server error while creating player");
    expect(CreatePresent).not.toHaveBeenCalled();
  });

  it("reports an error when CreatePresent fails", async () => {
    mockHappyPath();
    vi.mocked(CreatePresent).mockResolvedValue(false);
    const errors = await signup(makeInputs());
    expect(errors).toContain("Internal server error while creating present");
  });

  it("creates the player, present, session cookie, and redirects on success", async () => {
    mockHappyPath();
    vi.mocked(crypto.randomUUID).mockReturnValue("uuid-1" as never);

    await signup(makeInputs());

    expect(CreatePlayer).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Alice", room: "room-1", id: "uuid-1" }),
    );
    expect(CreatePresent).toHaveBeenCalledWith(
      expect.objectContaining({
        gifterId: "uuid-1",
        giftName: "Happy Holidays",
        items: [{ name: "Counter-Strike", gameId: 730, tags: ["FPS"] }],
        timesTraded: 0,
      }),
      "uuid-1",
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      "session",
      "uuid-1",
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
      }),
    );
    expect(redirect).toHaveBeenCalledWith("/room-1");
  });

  it("sets the session cookie to expire ~7 days out", async () => {
    mockHappyPath();
    vi.mocked(crypto.randomUUID).mockReturnValue("uuid-1" as never);
    const before = Date.now();

    await signup(makeInputs());

    const [, , opts] = cookieStore.set.mock.calls[0] as unknown as [
      string,
      string,
      { expires: Date },
    ];
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    expect(opts.expires.getTime()).toBeGreaterThanOrEqual(before + sevenDays - 1000);
    expect(opts.expires.getTime()).toBeLessThanOrEqual(Date.now() + sevenDays);
  });
});

describe("signup room ID normalization", () => {
  it("lowercases mixed-case room ID before calling CreatePlayer", async () => {
    mockHappyPath();
    vi.mocked(crypto.randomUUID).mockReturnValue("uuid-1" as never);

    await signup(makeInputs({ room: "RoOm-1" }));

    expect(CreatePlayer).toHaveBeenCalledWith(
      expect.objectContaining({ room: "room-1" }),
    );
  });

  it("lowercases room ID in the redirect path", async () => {
    mockHappyPath();
    vi.mocked(crypto.randomUUID).mockReturnValue("uuid-1" as never);

    await signup(makeInputs({ room: "RoOm-1" }));

    expect(redirect).toHaveBeenCalledWith("/room-1");
  });

  it("handles all-uppercase room ID", async () => {
    mockHappyPath();
    vi.mocked(crypto.randomUUID).mockReturnValue("uuid-1" as never);

    await signup(makeInputs({ room: "ABCDEF" }));

    expect(CreatePlayer).toHaveBeenCalledWith(
      expect.objectContaining({ room: "abcdef" }),
    );
    expect(redirect).toHaveBeenCalledWith("/abcdef");
  });

  it("handles mixed-case with numbers and special characters", async () => {
    mockHappyPath();
    vi.mocked(crypto.randomUUID).mockReturnValue("uuid-1" as never);

    await signup(makeInputs({ room: "Test123-RoOm" }));

    expect(CreatePlayer).toHaveBeenCalledWith(
      expect.objectContaining({ room: "test123-room" }),
    );
    expect(redirect).toHaveBeenCalledWith("/test123-room");
  });
});

describe("createPresent", () => {
  it("delegates to CreatePresent and returns its result", async () => {
    vi.mocked(CreatePresent).mockResolvedValue(true);
    const present = {
      gifterId: "p1",
      items: [],
      timesTraded: 0,
      maxSteals: 4,
      giftName: "gift",
      texture: new Blob([]),
    };
    expect(await createPresent(present, "p1")).toBe(true);
    expect(CreatePresent).toHaveBeenCalledWith(present, "p1");
  });
});
