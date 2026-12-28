"use client";

import { useCallback, useState } from "react";

const CDN_BASE = "https://cdn.cloudflare.steamstatic.com/steam/apps";

/** Vertical library image (2:3 aspect ratio, 600x900). Not available for all games. */
export function getVerticalImageUrl(gameId: string | number): string {
  return `${CDN_BASE}/${gameId}/library_600x900_2x.jpg`;
}

/** Horizontal header image (~460x215). Available for most games. */
export function getFallbackImageUrl(gameId: string | number): string {
  return `${CDN_BASE}/${gameId}/header.jpg`;
}

/**
 * Returns the best image URL for a Steam game, with automatic fallback.
 *
 * - Tries the vertical library image first (best visual fit for card layouts).
 * - On load error, falls back to the horizontal header image.
 * - Returns `undefined` when no gameId is provided.
 */
export function useSteamImageUrl(gameId: string | number | undefined): {
  imageUrl: string | undefined;
  onError: () => void;
} {
  const [failed, setFailed] = useState(false);

  const primary =
    gameId != null ? getVerticalImageUrl(gameId) : undefined;
  const fallback =
    gameId != null ? getFallbackImageUrl(gameId) : undefined;

  const imageUrl = failed ? fallback : primary;

  const onError = useCallback(() => setFailed(true), []);

  return { imageUrl, onError };
}