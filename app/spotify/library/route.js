import { NextResponse } from "next/server";

export async function GET(req) {
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return NextResponse.json(
      { error: "Missing Spotify access token" },
      { status: 401 }
    );
  }

  try {
    const [playlistsRes, artistsRes] = await Promise.all([
      fetch("https://api.spotify.com/v1/me/playlists?limit=50", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch("https://api.spotify.com/v1/me/following?type=artist&limit=50", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (!playlistsRes.ok || !artistsRes.ok) {
      return NextResponse.json(
        { error: "Failed to fetch Spotify library" },
        { status: playlistsRes.status || 502 }
      );
    }

    const [playlistsJson, artistsJson] = await Promise.all([
      playlistsRes.json(),
      artistsRes.json(),
    ]);

    const playlists = Array.isArray(playlistsJson?.items)
      ? playlistsJson.items.map(
          (pl) => ({
            id: `sp-pl-${pl.id}`,
            name: pl.name || "Untitled Playlist",
            subtitle: `Playlist • ${pl.owner?.display_name || "Spotify"} (${
              pl.tracks?.total ?? 0
            })`,
            query: pl.name || "top hits",
            artwork:
              pl.images?.[0]?.url ||
              "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=240&q=80",
            accent: "from-emerald-900/70 to-zinc-900",
          })
        )
      : [];

    const artistItems = artistsJson?.artists?.items;
    const artists = Array.isArray(artistItems)
      ? artistItems.map(
          (art) => ({
            id: `sp-art-${art.id}`,
            name: art.name || "Unknown Artist",
            tag: `Artist • ${art.genres?.[0] || "Spotify"}`,
            query: art.name || "",
            artwork:
              art.images?.[0]?.url ||
              "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=240&q=80",
          })
        )
      : [];

    return NextResponse.json({ playlists, artists });
  } catch {
    return NextResponse.json(
      { error: "Spotify library request failed" },
      { status: 500 }
    );
  }
}