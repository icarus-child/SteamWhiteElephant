import { NextRequest } from "next/server";

const STEAM_BROWSE_API = "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/";
const STEAM_CDN = "https://shared.steamstatic.com/store_item_assets/";

/**
 * Returns the hashed library capsule (tall portrait, 600x900) URL for a Steam
 * game.
 *
 * Newer games use a non-derivable hash in the CDN path, so the standard
 * `library_600x900_2x.jpg` path can 404. The GetItems endpoint exposes an
 * `asset_url_format` template plus per-asset hashed filenames, which lets us
 * build a URL that is always valid.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ gameId: string }> },
) {
  const { gameId } = await params;

  if (!gameId || !/^\d+$/.test(gameId)) {
    return Response.json({ error: "Invalid game ID" }, { status: 400 });
  }

  const input = {
    ids: [{ appid: Number(gameId) }],
    context: { language: "english", country_code: "US" },
    data_request: { include_assets: true },
  };

  const url = `${STEAM_BROWSE_API}?input_json=${encodeURIComponent(JSON.stringify(input))}`;

  const resp = await fetch(url, {
    headers: {
      Cookie: "birthtime=1041408001; wants_mature_content=1",
    },
  });

  if (!resp.ok) {
    return Response.json({ error: "Steam API error" }, { status: 502 });
  }

  const data = await resp.json();
  const items = data?.response?.store_items;
  const assets = items?.[0]?.assets;

  const format: string | undefined = assets?.asset_url_format;
  const fileName: string | undefined =
    assets?.library_capsule_2x ?? assets?.library_capsule;

  if (!format || !fileName) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }

  const imageUrl = STEAM_CDN + format.replace("${FILENAME}", fileName);

  return Response.json({ library_capsule: imageUrl }, {
    headers: {
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}