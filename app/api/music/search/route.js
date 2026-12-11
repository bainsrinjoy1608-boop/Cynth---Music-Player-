const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";

function upscaleArtwork(url) {
  if (!url || typeof url !== "string") return null;
  return url.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, "/600x600bb.$1");
}

function rankTrack(track, query) {
  const q = query.toLowerCase();
  const title = track.title.toLowerCase();
  const artist = track.artist.toLowerCase();

  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  if (title.includes(q)) return 2;
  if (artist.includes(q)) return 3;
  return 4;
}

export async function GET(request) {
  const query = new URL(request.url).searchParams
    .get("q")
    ?.trim()
    .slice(0, 100);

  if (!query) {
    return Response.json({ tracks: [] });
  }

  const url = new URL(ITUNES_SEARCH_URL);
  url.searchParams.set("term", query);
  url.searchParams.set("media", "music");
  url.searchParams.set("entity", "song");
  url.searchParams.set("country", "IN");
  url.searchParams.set("limit", "25");

  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return Response.json(
        { error: "ITUNES_SEARCH_FAILED", status: res.status },
        { status: res.status }
      );
    }

    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];

    const tracks = results
      .filter((item) => item && item.kind === "song" && item.trackId)
      .map((item) => {
        const previewUrl =
          typeof item.previewUrl === "string" && item.previewUrl.trim()
            ? item.previewUrl.trim()
            : null;
        const durationSec = item.trackTimeMillis
          ? Math.round(Number(item.trackTimeMillis) / 1000)
          : 30;

        return {
          id: String(item.trackId),
          title: item.trackName || "Untitled Track",
          artist: item.artistName || "Unknown Artist",
          album: item.collectionName || "",
          artwork: upscaleArtwork(item.artworkUrl100 || item.artworkUrl60),
          durationSec,
          previewDurationSec: 30,
          previewUrl,
          streamUrl: previewUrl,
          storeUrl: item.trackViewUrl || null,
        };
      })
      .filter((t) => Boolean(t.previewUrl))
      .sort((a, b) => rankTrack(a, query) - rankTrack(b, query));

    return Response.json({ tracks });
  } catch (err) {
    const isTimeout =
      err?.name === "TimeoutError" || err?.name === "AbortError";
    return Response.json(
      {
        error: isTimeout ? "ITUNES_SEARCH_TIMEOUT" : "ITUNES_SEARCH_ERROR",
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}