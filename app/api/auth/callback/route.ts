import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getSpotifyConfig, saveSession } from "@/lib/spotify";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("cynth_sp_oauth_state")?.value;
  cookieStore.delete("cynth_sp_oauth_state");

  if (error || !code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/?auth_error=spotify_denied", request.url));
  }

  const { clientId, clientSecret, redirectUri } = getSpotifyConfig();
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "code",
      code,
      redirect_uri: redirectUri,
    }),
    cache: "no-store",
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(new URL("/?auth_error=token_exchange", request.url));
  }

  const data = await tokenRes.json();
  await saveSession(data);

  return NextResponse.redirect(new URL("/", request.url));
}