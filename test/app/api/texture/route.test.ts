import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DBURL, firstRequest, setFetchImpl } from "../../../db/fetch";
import { GET } from "@/app/api/texture/route";

function request(query = ""): Promise<Response> {
  return GET(new Request("http://localhost:3000/api/texture" + query));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/texture", () => {
  it("proxies the backend texture and labels it as a PNG", async () => {
    setFetchImpl(() => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));

    const res = await request("?id=player-1");

    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + "texture?id=player-1",
    );
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });

  it("still serves the response body when the backend is unhappy", async () => {
    setFetchImpl(() => new Response("nope", { status: 404 }));

    const res = await request("?id=ghost");

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("nope");
  });

  it("forwards the raw id even when it is missing from the query", async () => {
    setFetchImpl(() => new Response("", { status: 200 }));

    await request();

    expect(firstRequest().url.toString()).toBe(
      DEFAULT_DBURL + "texture?id=null",
    );
  });
});