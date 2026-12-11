import { NextResponse } from "next/server";
import { getValidSpotifyAccessToken } from "@/lib/spotify";

export async function GET() {
  const token = await getValidSpotifyAccessToken({ persistCookie: true });
  if (!token) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }
  return NextResponse.json({ accessToken: token });
}