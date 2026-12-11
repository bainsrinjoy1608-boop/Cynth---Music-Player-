import { NextRequest, NextResponse } from "next/server";
import { getValidSpotifyAccessToken } from "@/lib/spotify";

interface SpotifySearchResponse {
  tracks?: {
    items?: SpotifySearchTrack[] | null;
  } | null;
  playlists?: {
    items?: (SpotifySearchPlaylist | null)[] | null;
  } | null;
  artists?: {
    items?: SpotifySearchArtist[] | null;
  } | null;
}

interface SpotifySearchTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  explicit: boolean;
  artists?: { id: string; name: string }[] | null;
  album?: {
    id?: string;
    name?: string;
    images?: { url?: string | null }[] | null;
  } | null;
}

interface SpotifySearchPlaylist {
  id: string;
  uri: string;
  name: string;
  owner?: { display_name?: string | null } | null;
  images?: { url?: string | null }[] | null;
}

interface SpotifySearchArtist {
  id: string;
  uri: string;
  name: string;
  images?: { url?: string | null }[] | null;
}

export async function GET(request: NextRequest) {
  const token = await getValidSpotifyAccessToken({ persistCookie: true });
  if (!token) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json({ tracks: [], playlists: [], artists: [] });
  }

  const url = new URL("https://api.spotify.com/v1/search");
  url.searchParams.set("q", q);
  url.searchParams.set("type", "track,playlist,artist");
  url.searchParams.set("limit", "10");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    return NextResponse.json(
      { error: "SPOTIFY_SEARCH_FAILED", status: res.status },
      { status: res.status }
    );
  }

  const raw: SpotifySearchResponse = await res.json();

  const tracks = (raw.tracks?.items ?? []).map((t) => ({
    id: t.id,
    uri: t.uri,
    name: t.name,
    durationMs: t.duration_ms,
    explicit: t.explicit,
    artists: (t.artists ?? []).map((a) => ({
      id: a.id,
      name: a.name,
    })),
    album: {
      id: t.album?.id,
      name: t.album?.name,
      image: t.album?.images?.[0]?.url ?? null,
    },
  }));

  const playlists = (raw.playlists?.items ?? [])
    .filter((p): p is SpotifySearchPlaylist => p !== null)
    .map((p) => ({
      id: p.id,
      uri: p.uri,
      name: p.name,
      owner: p.owner?.display_name ?? "Spotify",
      image: p.images?.[0]?.url ?? null,
    }));

  const artists = (raw.artists?.items ?? []).map((a) => ({
    id: a.id,
    uri: a.uri,
    name: a.name,
    image: a.images?.[0]?.url ?? null,
  }));

  return NextResponse.json({ tracks, playlists, artists });
}