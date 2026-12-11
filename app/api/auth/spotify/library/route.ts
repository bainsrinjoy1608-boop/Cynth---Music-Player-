import { NextRequest, NextResponse } from "next/server";
import { getValidSpotifyAccessToken } from "@/lib/spotify";

export async function PUT(request: NextRequest) {
  const token = await getValidSpotifyAccessToken({ persistCookie: true });
  if (!token) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  const { uris } = await request.json();
  if (!Array.isArray(uris) || uris.length === 0) {
    return NextResponse.json({ error: "URIS_REQUIRED" }, { status: 400 });
  }

  const url = new URL("https://api.spotify.com/v1/me/library");
  url.searchParams.set("uris", uris.join(","));

  const res = await fetch(url.toString(), {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    return NextResponse.json({ error: "SAVE_FAILED" }, { status: res.status });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const token = await getValidSpotifyAccessToken({ persistCookie: true });
  if (!token) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  const { uris } = await request.json();
  if (!Array.isArray(uris) || uris.length === 0) {
    return NextResponse.json({ error: "URIS_REQUIRED" }, { status: 400 });
  }

  const url = new URL("https://api.spotify.com/v1/me/library");
  url.searchParams.set("uris", uris.join(","));

  const res = await fetch(url.toString(), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    return NextResponse.json({ error: "REMOVE_FAILED" }, { status: res.status });
  }

  return NextResponse.json({ ok: true });
}