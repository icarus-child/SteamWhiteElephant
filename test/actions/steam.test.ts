import { describe, it, expect, vi, beforeEach } from "vitest";
import { GetSteamGameName, GetSteamGameInfo, ParseGameId } from "@/actions/steam";

vi.mock("cheerio", () => {
  const load = (html: string) => {
    // Very small fake cheerio that handles the selectors used in steam.ts
    const cheerio = (selector: unknown) => {
      // When called with a string selector
      if (typeof selector === "string") {
        if (selector === "#appHubAppName") {
          const match = html.match(/<div id="appHubAppName"[^>]*>([^<]*)<\/div>/);
          return { text: () => (match ? match[1] : "") };
        }
        if (selector === "a.app_tag") {
          const matches = [
            ...html.matchAll(/<a class="app_tag"[^>]*>([^<]*)<\/a>/g),
          ];
          // In real cheerio, .map(callback) passes (index, element) to the callback.
          // The element can be passed back to cheerio() to re-select it.
          // We represent elements as objects that the cheerio() function can also accept.
          const elements = matches.map((m) => ({ __text: m[1] }));
          return {
            map: (callback: (index: number, element: unknown) => string) => ({
              toArray: () => elements.map((el, i) => callback(i, el)),
            }),
          };
        }
        return { text: () => "" };
      }
      // When called with an element object (from cheerio().map() re-wrapping)
      if (selector && typeof selector === "object" && "__text" in selector) {
        return { text: () => (selector as { __text: string }).__text };
      }
      return { text: () => "" };
    };
    return cheerio as unknown as typeof import("cheerio").load;
  };
  return { load };
});

function mockFetchResponse(html: string, ok = true) {
  global.fetch = vi.fn().mockResolvedValue({
    ok,
    blob: () => Promise.resolve(new Blob([html])),
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("ParseGameId", () => {
  it("parses a plain numeric game ID", async () => {
    expect(await ParseGameId("440" as unknown as FormDataEntryValue)).toBe(440);
  });

  it("parses a numeric ID with surrounding whitespace", async () => {
    expect(
      await ParseGameId("  730  " as unknown as FormDataEntryValue),
    ).toBe(730);
  });

  it("extracts the app ID from a full Steam store URL", async () => {
    const url =
      "https://store.steampowered.com/app/730/CounterStrike_Global_Offensive/" as unknown as FormDataEntryValue;
    expect(await ParseGameId(url)).toBe(730);
  });

  it("handles URLs without a trailing slash", async () => {
    expect(await ParseGameId("https://store.steampowered.com/app/570" as unknown as FormDataEntryValue)).toBe(570);
  });

  it("returns null for a non-numeric string that is not a URL", async () => {
    expect(await ParseGameId("not-a-game" as unknown as FormDataEntryValue)).toBeNull();
  });

  it("returns null for an empty string", async () => {
    expect(await ParseGameId("" as unknown as FormDataEntryValue)).toBeNull();
  });
});

describe("GetSteamGameName", () => {
  it("returns the app name from the page", async () => {
    mockFetchResponse('<div id="appHubAppName">Team Fortress 2</div>');
    expect(await GetSteamGameName(440)).toBe("Team Fortress 2");
  });

  it("returns an empty string when the name element is missing", async () => {
    mockFetchResponse("<html><body>nope</body></html>");
    expect(await GetSteamGameName(440)).toBe("");
  });

  it("returns an error message when fetch is not ok", async () => {
    mockFetchResponse("", false);
    expect(await GetSteamGameName(440)).toBe("Failed to contact steam servers");
  });

  it("requests the correct Steam app URL", async () => {
    mockFetchResponse('<div id="appHubAppName">X</div>');
    await GetSteamGameName(1234);
    expect(global.fetch).toHaveBeenCalledWith(
      "https://store.steampowered.com/app/1234",
      expect.objectContaining({ method: "GET" }),
    );
  });
});

describe("GetSteamGameInfo", () => {
  const html = `
    <html>
      <body>
        <div id="appHubAppName">Dota 2</div>
        <a class="app_tag">  MOBA  </a>
        <a class="app_tag">Free To Play</a>
      </body>
    </html>`;

  it("returns name, tags and gameId on success", async () => {
    mockFetchResponse(html);
    const info = await GetSteamGameInfo(570);
    expect(info).toEqual({
      name: "Dota 2",
      tags: ["MOBA", "Free To Play"],
      gameId: 570,
      ok: true,
    });
  });

  it("trims surrounding whitespace from tags", async () => {
    mockFetchResponse(html);
    const info = await GetSteamGameInfo(570);
    expect(info.tags[0]).toBe("MOBA");
  });

  it("returns an empty result when fetch is not ok", async () => {
    mockFetchResponse("", false);
    const info = await GetSteamGameInfo(570);
    expect(info).toEqual({ name: "", tags: [], gameId: NaN, ok: false });
  });
});
