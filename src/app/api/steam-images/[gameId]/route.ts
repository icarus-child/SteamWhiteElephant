import { NextRequest } from "next/server";

type SteamImageUrls = {
  header_image?: string;
  capsule_image?: string;
  library_hero?: string;
  library_600x900?: string;
};

/**
 * Proxies the Steam Store API appdetails endpoint to extract image URLs.
 * Uses the hashed `store_item_assets` URLs which are always valid,
 * even for games where the standard CDN path pattern 404s.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ gameId: string }> },
) {
  const { gameId } = await params;

  if (!gameId || !/^\d+$/.test(gameId)) {
    return Response.json({ error: "Invalid game ID" }, { status: 400 });
  }

  const resp = await fetch(
    `https://store.steampowered.com/api/appdetails?appids=${gameId}&l=english`,
    {
      headers: {
        Cookie:
          'birthtime=1041408001; wants_mature_content=1',
      },
    },
  );

  if (!resp.ok) {
    return Response.json({ error: "Steam API error" }, { status: 502 });
  }

  const data = await resp.json();
  const appData = data[gameId]?.data;

  if (!appData) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }

  const urls: SteamImageUrls = {
    header_image: appData.header_image,
    capsule_image: appData.capsule_image,
  };

  return Response.json(urls, {
    headers: {
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}