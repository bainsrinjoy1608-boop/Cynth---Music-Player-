import { NextRequest, NextResponse } from "next/server";
import { getValidSpotifyAccessToken } from "@/lib/spotify";

export async function POST(request: NextRequest) {
  const token = await getValidSpotifyAccessToken({ persistCookie: true });
  if (!token) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  const body = await request.json();
  const { action, deviceId, uri, uris, contextUri, positionMs, volumePercent } =
    body;

  const deviceQuery = deviceId
    ? `?device_id=${encodeURIComponent(deviceId)}`
    : "";

  let endpoint = "";
  let method: "PUT" | "POST" = "PUT";
  let payload: unknown = undefined;

  switch (action) {
    case "play": {
      endpoint = `https://api.spotify.com/v1/me/player/play${deviceQuery}`;
      method = "PUT";
      if (uri) payload = { uris: [uri], position_ms: positionMs ?? 0 };
      else if (Array.isArray(uris) && uris.length > 0)
        payload = { uris, position_ms: positionMs ?? 0 };
      else if (contextUri)
        payload = { context_uri: contextUri, position_ms: positionMs ?? 0 };
      break;
    }
    case "pause": {
      endpoint = `https://api.spotify.com/v1/me/player/pause${deviceQuery}`;
      method = "PUT";
      break;
    }
    case "next": {
      endpoint = `https://api.spotify.com/v1/me/player/next${deviceQuery}`;
      method = "POST";
      break;
    }
    case "previous": {
      endpoint = `https://api.spotify.com/v1/me/player/previous${deviceQuery}`;
      method = "POST";
      break;
    }
    case "seek": {
      const pos = Math.max(0, Math.floor(Number(positionMs ?? 0)));
      endpoint = `https://api.spotify.com/v1/me/player/seek?position_ms=${pos}${
        deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : ""
      }`;
      method = "PUT";
      break;
    }
    case "volume": {
      const vol = Math.min(
        100,
        Math.max(0, Math.round(Number(volumePercent ?? 50)))
      );
      endpoint = `https://api.spotify.com/v1/me/player/volume?volume_percent=${vol}${
        deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : ""
      }`;
      method = "PUT";
      break;
    }
    default:
      return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  }

  const res = await fetch(endpoint, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });

  if (res.status === 204 || res.ok) {
    return NextResponse.json({ ok: true });
  }

  const errJson = await res.json().catch(() => ({}));
  return NextResponse.json(
    {
      error: errJson?.error?.reason || "PLAYER_COMMAND_FAILED",
      message: errJson?.error?.message || "Spotify rejected playback command",
    },
    { status: res.status }
  );
}