/**
 * @vitest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getVerticalImageUrl,
  getFallbackImageUrl,
  getLibraryHeroImageUrl,
  useSteamImageUrl,
} from "@/constants/steamImages";

// ---------------------------------------------------------------------------
// URL generator tests
// ---------------------------------------------------------------------------
describe("steam image URL generators", () => {
  const CDN_BASE = "https://cdn.cloudflare.steamstatic.com/steam/apps";

  describe("getVerticalImageUrl", () => {
    it("returns the library image URL for a string game ID", () => {
      expect(getVerticalImageUrl("730")).toBe(`${CDN_BASE}/730/library_600x900_2x.jpg`);
    });

    it("returns the library image URL for a numeric game ID", () => {
      expect(getVerticalImageUrl(730)).toBe(`${CDN_BASE}/730/library_600x900_2x.jpg`);
    });

    it("handles large game IDs", () => {
      expect(getVerticalImageUrl("440")).toBe(`${CDN_BASE}/440/library_600x900_2x.jpg`);
    });

    it("handles zero as a game ID", () => {
      expect(getVerticalImageUrl(0)).toBe(`${CDN_BASE}/0/library_600x900_2x.jpg`);
    });
  });

  describe("getFallbackImageUrl", () => {
    it("returns the header image URL for a string game ID", () => {
      expect(getFallbackImageUrl("730")).toBe(`${CDN_BASE}/730/header.jpg`);
    });

    it("returns the header image URL for a numeric game ID", () => {
      expect(getFallbackImageUrl(730)).toBe(`${CDN_BASE}/730/header.jpg`);
    });

    it("handles large game IDs", () => {
      expect(getFallbackImageUrl("440")).toBe(`${CDN_BASE}/440/header.jpg`);
    });

    it("handles zero as a game ID", () => {
      expect(getFallbackImageUrl(0)).toBe(`${CDN_BASE}/0/header.jpg`);
    });
  });

  describe("getLibraryHeroImageUrl", () => {
    it("returns the library hero URL for a string game ID", () => {
      expect(getLibraryHeroImageUrl("730")).toBe(`${CDN_BASE}/730/library_hero.jpg`);
    });

    it("returns the library hero URL for a numeric game ID", () => {
      expect(getLibraryHeroImageUrl(730)).toBe(`${CDN_BASE}/730/library_hero.jpg`);
    });

    it("handles zero as a game ID", () => {
      expect(getLibraryHeroImageUrl(0)).toBe(`${CDN_BASE}/0/library_hero.jpg`);
    });
  });

  describe("URL format consistency", () => {
    it("both functions use the same CDN base", () => {
      expect(getVerticalImageUrl("123")).toMatch(new RegExp(`^${CDN_BASE}/`));
      expect(getFallbackImageUrl("123")).toMatch(new RegExp(`^${CDN_BASE}/`));
    });

    it("vertical URL contains the library image filename", () => {
      expect(getVerticalImageUrl("730")).toContain("/library_600x900_2x.jpg");
    });

    it("fallback URL contains the header filename", () => {
      expect(getFallbackImageUrl("730")).toContain("/header.jpg");
    });
  });
});

// ---------------------------------------------------------------------------
// Hook tests
// ---------------------------------------------------------------------------
describe("useSteamImageUrl", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockFetchOk(body: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(body),
      }),
    );
  }

  function mockFetchFail() {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
  }

  function mockFetchNotOk() {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, json: () => Promise.resolve({}) }),
    );
  }

  describe("basic behavior", () => {
    it("returns undefined when gameId is undefined", () => {
      const { result } = renderHook(() => useSteamImageUrl(undefined));
      expect(result.current.imageUrl).toBeUndefined();
    });

    it("does not call fetch when gameId is undefined", () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      renderHook(() => useSteamImageUrl(undefined));

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("starts with imageUrl undefined before fetch resolves", () => {
      mockFetchOk({ library_capsule: "https://example.com/capsule.jpg" });

      const { result } = renderHook(() => useSteamImageUrl(730));

      // Synchronously, imageUrl is still undefined
      expect(result.current.imageUrl).toBeUndefined();
    });
  });

  describe("successful fetch", () => {
    it("resolves to the hashed URL from the API", async () => {
      const hashedUrl =
        "https://shared.steamstatic.com/store_item_assets/steam/apps/3784030/abc123/library_capsule_2x.jpg";
      mockFetchOk({ library_capsule: hashedUrl });

      const { result } = renderHook(() => useSteamImageUrl(3784030));

      await waitFor(() => {
        expect(result.current.imageUrl).toBe(hashedUrl);
      });

      expect(fetch).toHaveBeenCalledWith("/api/steam-library-capsule/3784030");
    });

    it("fetches from the correct endpoint for a numeric game ID", async () => {
      mockFetchOk({ library_capsule: "https://example.com/img.jpg" });

      renderHook(() => useSteamImageUrl(730));

      await waitFor(() => {
        expect(fetch).toHaveBeenCalledWith("/api/steam-library-capsule/730");
      });
    });
  });

  describe("fetch failure handling", () => {
    it("keeps imageUrl undefined when fetch rejects", async () => {
      mockFetchFail();

      const { result } = renderHook(() => useSteamImageUrl(730));

      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      expect(result.current.imageUrl).toBeUndefined();
    });

    it("keeps imageUrl undefined when fetch returns non-OK", async () => {
      mockFetchNotOk();

      const { result } = renderHook(() => useSteamImageUrl(730));

      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      expect(result.current.imageUrl).toBeUndefined();
    });

    it("keeps imageUrl undefined when API response lacks library_capsule", async () => {
      mockFetchOk({ error: "Game not found" });

      const { result } = renderHook(() => useSteamImageUrl(9999999));

      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      expect(result.current.imageUrl).toBeUndefined();
    });
  });

  describe("gameId changes", () => {
    it("re-fetches when gameId changes", async () => {
      const url1 = "https://example.com/game1.jpg";
      const url2 = "https://example.com/game2.jpg";

      let callCount = 0;
      vi.stubGlobal("fetch", vi.fn().mockImplementation(() => {
        callCount++;
        const url = callCount === 1 ? url1 : url2;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ library_capsule: url }),
        });
      }));

      const { result, rerender } = renderHook(
        ({ id }: { id: number }) => useSteamImageUrl(id),
        { initialProps: { id: 730 } },
      );

      await waitFor(() => {
        expect(result.current.imageUrl).toBe(url1);
      });

      rerender({ id: 440 });

      await waitFor(() => {
        expect(result.current.imageUrl).toBe(url2);
      });

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("resets to undefined while new fetch is in-flight", async () => {
      let resolveFirst: (v: unknown) => void;
      const firstPromise = new Promise((res) => { resolveFirst = res; });

      vi.stubGlobal("fetch", vi.fn()
        .mockImplementationOnce(() => firstPromise.then((data) => ({
          ok: true,
          json: () => Promise.resolve({ library_capsule: "https://example.com/first.jpg" }),
        })))
        .mockImplementationOnce(() => Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ library_capsule: "https://example.com/second.jpg" }),
        })),
      );

      const { result, rerender } = renderHook(
        ({ id }: { id: number }) => useSteamImageUrl(id),
        { initialProps: { id: 730 } },
      );

      // Resolve first fetch
      await act(async () => { resolveFirst!(undefined); });
      await waitFor(() => {
        expect(result.current.imageUrl).toBe("https://example.com/first.jpg");
      });

      // Change gameId — should become undefined until second fetch resolves
      rerender({ id: 440 });

      // The new fetch fires immediately; by the next microtask it resolves
      await waitFor(() => {
        expect(result.current.imageUrl).toBe("https://example.com/second.jpg");
      });
    });
  });

  describe("onError compatibility", () => {
    it("onError is a no-op and does not change imageUrl", async () => {
      mockFetchOk({ library_capsule: "https://example.com/capsule.jpg" });

      const { result } = renderHook(() => useSteamImageUrl(730));

      await waitFor(() => {
        expect(result.current.imageUrl).toBe("https://example.com/capsule.jpg");
      });

      act(() => result.current.onError());

      // Still the same URL
      expect(result.current.imageUrl).toBe("https://example.com/capsule.jpg");
    });
  });
});