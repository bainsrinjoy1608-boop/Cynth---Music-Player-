import { NextResponse } from "next/server";

const JIOSAAVN_BASE = (process.env.JIOSAAVN_API_URL || "http://localhost:3000").replace(/\/+$/, "");

function pickBestAudioUrl(song) {
  if (!song) return null;

  if (Array.isArray(song.downloadUrl) && song.downloadUrl.length > 0) {
    const preferred = ["320kbps", "160kbps", "96kbps", "48kbps", "12kbps"];
    for (const quality of preferred) {
      const match = song.downloadUrl.find(
        (item) => String(item?.quality || "").toLowerCase() === quality && item?.url
      );
      if (match?.url) return match.url;
    }
    const last = song.downloadUrl[song.downloadUrl.length - 1];
    if (last?.url) return last.url;
  }

  return song.url || song.media_url || null;
}

function getArtistNames(song) {
  if (typeof song?.primaryArtists === "string" && song.primaryArtists.trim()) {
    return song.primaryArtists.trim();
  }
  const primary = song?.artists?.primary;
  if (Array.isArray(primary) && primary.length > 0) {
    return primary.map((a) => a?.name).filter(Boolean).join(", ");
  }
  return "Unknown Artist";
}

async function resolveFromJioSaavn(query, artist = "") {
  const combinedQuery = [query, artist].filter(Boolean).join(" ").trim();
  if (!combinedQuery) return null;

  const searchUrl = `${JIOSAAVN_BASE}/api/search/songs?query=${encodeURIComponent(combinedQuery)}&limit=5`;
  const res = await fetch(searchUrl, { cache: "no-store" });
  if (!res.ok) return null;

  const data = await res.json();
  const results = data?.data?.results || data?.results || (Array.isArray(data?.data) ? data.data : []);
  if (!Array.isArray(results) || results.length === 0) return null;

  for (const track of results) {
    const streamUrl = pickBestAudioUrl(track);
    if (streamUrl) {
      return {
        source: "jiosaavn",
        isFullTrack: true,
        streamUrl,
        title: track.name || query,
        artist: getArtistNames(track),
        duration: Number(track.duration) || null,
      };
    }
  }

  return null;
}

async function resolveFromItunesFallback(query, artist = "") {
  const term = [query, artist].filter(Boolean).join(" ").trim();
  if (!term) return null;

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=5`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;

  const data = await res.json();
  const track = Array.isArray(data?.results)
    ? data.results.find((item) => Boolean(item?.previewUrl))
    : null;

  if (!track?.previewUrl) return null;

  return {
    source: "itunes",
    isFullTrack: false,
    streamUrl: track.previewUrl,
    title: track.trackName || query,
    artist: track.artistName || artist || "Unknown Artist",
    duration: 30,
  };
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = (searchParams.get("query") || searchParams.get("q") || "").trim();
    const artist = (searchParams.get("artist") || "").trim();

    if (!query) {
      return NextResponse.json({ error: "Missing query parameter" }, { status: 400 });
    }

    try {
      const saavnTrack = await resolveFromJioSaavn(query, artist);
      if (saavnTrack) {
        return NextResponse.json(saavnTrack);
      }
    } catch {
      // Fall through to iTunes preview fallback when local JioSaavn wrapper is unreachable
    }

    const previewTrack = await resolveFromItunesFallback(query, artist);
    if (previewTrack) {
      return NextResponse.json(previewTrack);
    }

    return NextResponse.json({ error: "No playable stream found" }, { status: 404 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to resolve track" },
      { status: 500 }
    );
  }
}