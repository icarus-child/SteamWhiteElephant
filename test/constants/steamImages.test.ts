import { describe, it, expect } from "vitest";
import { getVerticalImageUrl, getFallbackImageUrl } from "@/constants/steamImages";

describe("steam image URL generators", () => {
  const CDN_BASE = "https://cdn.cloudflare.steamstatic.com/steam/apps";

  describe("getVerticalImageUrl", () => {
    it("returns the library image URL for a string game ID", () => {
      const url = getVerticalImageUrl("730");
      expect(url).toBe(`${CDN_BASE}/730/library_600x900_2x.jpg`);
    });

    it("returns the library image URL for a numeric game ID", () => {
      const url = getVerticalImageUrl(730);
      expect(url).toBe(`${CDN_BASE}/730/library_600x900_2x.jpg`);
    });

    it("handles large game IDs", () => {
      const url = getVerticalImageUrl("440");
      expect(url).toBe(`${CDN_BASE}/440/library_600x900_2x.jpg`);
    });

    it("handles zero as a game ID", () => {
      const url = getVerticalImageUrl(0);
      expect(url).toBe(`${CDN_BASE}/0/library_600x900_2x.jpg`);
    });
  });

  describe("getFallbackImageUrl", () => {
    it("returns the header image URL for a string game ID", () => {
      const url = getFallbackImageUrl("730");
      expect(url).toBe(`${CDN_BASE}/730/header.jpg`);
    });

    it("returns the header image URL for a numeric game ID", () => {
      const url = getFallbackImageUrl(730);
      expect(url).toBe(`${CDN_BASE}/730/header.jpg`);
    });

    it("handles large game IDs", () => {
      const url = getFallbackImageUrl("440");
      expect(url).toBe(`${CDN_BASE}/440/header.jpg`);
    });

    it("handles zero as a game ID", () => {
      const url = getFallbackImageUrl(0);
      expect(url).toBe(`${CDN_BASE}/0/header.jpg`);
    });
  });

  describe("URL format consistency", () => {
    it("both functions use the same CDN base", () => {
      const vertical = getVerticalImageUrl("123");
      const fallback = getFallbackImageUrl("123");

      expect(vertical).toMatch(new RegExp(`^${CDN_BASE}/`));
      expect(fallback).toMatch(new RegExp(`^${CDN_BASE}/`));
    });

    it("vertical URL contains the library image filename", () => {
      const url = getVerticalImageUrl("730");
      expect(url).toContain("/library_600x900_2x.jpg");
    });

    it("fallback URL contains the header filename", () => {
      const url = getFallbackImageUrl("730");
      expect(url).toContain("/header.jpg");
    });
  });
});