import { describe, it, expect, vi, beforeEach } from "vitest";
import { getPlayerWrapper } from "@/actions/fetch_player";
import { GetPlayer } from "@/db/players";
import { RoomPlayer } from "@/types/player";

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

vi.mock("@/db/players", () => ({
  GetPlayer: vi.fn(),
}));

const { cookies } = await import("next/headers");

function mockSessionCookie(value: string | undefined) {
  vi.mocked(cookies).mockResolvedValue({
    get: (name: string) =>
      name === "session" && value !== undefined
        ? { name: "session", value }
        : undefined,
  } as unknown as Awaited<ReturnType<typeof cookies>>);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getPlayerWrapper", () => {
  it("returns undefined when there is no session cookie", async () => {
    mockSessionCookie(undefined);
    expect(await getPlayerWrapper()).toBeUndefined();
    expect(GetPlayer).not.toHaveBeenCalled();
  });

  it("fetches the player using the session cookie value", async () => {
    const player: RoomPlayer = {
      id: "abc-123",
      name: "Alice",
      room: "room-1",
      present: undefined,
    };
    vi.mocked(GetPlayer).mockResolvedValue(player);
    mockSessionCookie("abc-123");

    expect(await getPlayerWrapper()).toEqual(player);
    expect(GetPlayer).toHaveBeenCalledWith("abc-123");
  });

  it("propagates undefined when GetPlayer finds nothing", async () => {
    vi.mocked(GetPlayer).mockResolvedValue(undefined);
    mockSessionCookie("abc-123");

    expect(await getPlayerWrapper()).toBeUndefined();
  });
});