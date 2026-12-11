import { NextResponse } from "next/server";
import { feedSections, userTokenFrom } from "@/lib/spotify";

const AUDIUS_API_BASE = "https://discoveryprovider.audius.co/v1";
const APP_NAME = "Cynth";

function pickArtwork(artwork) {
  if (!artwork || typeof artwork !== "object") return null;
  return artwork["480x480"] || artwork["1000x1000"] || artwork["150x150"] || null;
}

async function getIndependentFeed(limit = 10) {
  try {
    const url = new URL(`${AUDIUS_API_BASE}/tracks/trending`);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("app_name", APP_NAME);

    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return { authenticated: false, sections: [] };
    }

    const json = await res.json();
    const rawTracks = Array.isArray(json?.data) ? json.data : [];

    const items = rawTracks
      .filter((t) => t && t.is_streamable !== false && t.id)
      .map((t) => {
        const id = String(t.id);
        return {
          id,
          title: t.title || "Untitled Track",
          artist: t.user?.name || "Independent Artist",
          artwork: pickArtwork(t.artwork),
          durationSec: Number(t.duration ?? 0),
          streamUrl: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(id)}/stream?app_name=${APP_NAME}`,
          type: "track",
        };
      });

    return {
      authenticated: false,
      sections: items.length
        ? [
            {
              id: "trending-audius",
              title: "Trending on Cynth",
              items,
            },
          ]
        : [],
    };
  } catch {
    return { authenticated: false, sections: [] };
  }
}

export async function GET() {
  try {
    const token = await userTokenFrom();
    if (!token) {
      const fallback = await getIndependentFeed(10);
      return NextResponse.json(fallback);
    }

    const data = await feedSections({ accessToken: token, limit: 10 });
    return NextResponse.json(data);
  } catch (err) {
    const status = err?.status && Number.isInteger(err.status) ? err.status : 200;
    if (status >= 500) {
      return NextResponse.json(
        { authenticated: false, sections: [], error: err?.message || "Feed error" },
        { status: 500 }
      );
    }
    return NextResponse.json({ authenticated: false, sections: [] });
  }
}