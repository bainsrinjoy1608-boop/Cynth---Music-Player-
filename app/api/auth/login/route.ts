import crypto from "crypto";
import { NextResponse } from "next/server";
import { getSpotifyConfig, getSpotifyScopes } from "@/lib/spotify";

export async function GET() {
  const { clientId, redirectUri } = getSpotifyConfig();
  const state = crypto.randomBytes(16).toString("hex");

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    scope: getSpotifyScopes().join(" "),
    redirect_uri: redirectUri,
    state,
    show_dialog: "false",
  });

  const response = NextResponse.redirect(
    `https://accounts.spotify.com/authorize?${params.toString()}`
  );

  response.cookies.set("cynth_sp_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });

  return response;
}