import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/opened/route";

vi.mock("@/db/present", () => ({
  GetPresentStolenThisRound: vi.fn(),
}));

import { GetPresentStolenThisRound } from "@/db/present";

const getStolen = vi.mocked(GetPresentStolenThisRound);

function request(query = ""): Promise<Response> {
  return GET(new Request("http://localhost:3000/api/opened" + query));
}

afterEach(() => {
  vi.restoreAllMocks();
  getStolen.mockReset();
});

describe("GET /api/opened", () => {
  it("rejects a request without an id", async () => {
    const res = await request();

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Missing id" });
    expect(getStolen).not.toHaveBeenCalled();
  });

  it("rejects an empty id", async () => {
    const res = await request("?id=");

    expect(res.status).toBe(400);
    expect(getStolen).not.toHaveBeenCalled();
  });

  it("passes the id through and returns the stolen flag", async () => {
    getStolen.mockResolvedValue(true);

    const res = await request("?id=room-1");

    expect(getStolen).toHaveBeenCalledWith("room-1");
    expect(await res.json()).toBe(true);
  });

  it("coerces a falsy flag to false", async () => {
    getStolen.mockResolvedValue(false);

    const res = await request("?id=room-1");

    expect(await res.json()).toBe(false);
  });
});