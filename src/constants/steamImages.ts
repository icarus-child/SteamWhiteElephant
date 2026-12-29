"use client";

import { useCallback, useEffect, useState } from "react";

const CDN_BASE = "https://cdn.cloudflare.steamstatic.com/steam/apps";

/** Vertical library image (2:3 aspect ratio, 600x900). Not available for all games. */
export function getVerticalImageUrl(gameId: string | number): string {
  return `${CDN_BASE}/${gameId}/library_600x900_2x.jpg`;
}

/** Horizontal header image (~460x215). Available for most games. */
export function getFallbackImageUrl(gameId: string | number): string {
  return `${CDN_BASE}/${gameId}/header.jpg`;
}

/** Wide library hero image. Even more games provide this than the two above. */
export function getLibraryHeroImageUrl(gameId: string | number): string {
  return `${CDN_BASE}/${gameId}/library_hero.jpg`;
}

/**
 * Fetches the hashed library capsule (tall portrait, 600x900) URL from our
 * proxy route, which resolves the non-derivable hash for any game via the
 * Steam GetItems endpoint.
 */
async function fetchLibraryCapsule(
  gameId: string | number,
): Promise<string | undefined> {
  try {
    const resp = await fetch(`/api/steam-library-capsule/${gameId}`);
    if (!resp.ok) return undefined;
    const data = await resp.json();
    return data.library_capsule ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Returns the image URL for a Steam game, resolved from the hashed library
 * capsule via `/api/steam-library-capsule/[gameId]`.
 *
 * - `imageUrl` is `undefined` until the hashed URL resolves.
 * - State resets automatically when `gameId` changes.
 * - `onError` is kept for API compatibility but no longer drives the chain;
 *   resolution is handled by the fetch above.
 */
export function useSteamImageUrl(gameId: string | number | undefined): {
  imageUrl: string | undefined;
  onError: () => void;
} {
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);

  // Resolve the hashed URL whenever gameId changes
  useEffect(() => {
    if (gameId == null) {
      setImageUrl(undefined);
      return;
    }

    let cancelled = false;
    fetchLibraryCapsule(gameId).then((url) => {
      if (!cancelled) setImageUrl(url);
    });

    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const onError = useCallback(() => { }, []);

  return { imageUrl, onError };
}
