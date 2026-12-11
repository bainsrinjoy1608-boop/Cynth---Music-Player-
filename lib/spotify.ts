import { cookies } from "next/headers";

const SPOTIFY_ACCOUNTS_URL = "https://accounts.spotify.com";

export interface SpotifyTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

export class SpotifyError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "SPOTIFY_ERROR") {
    super(message);
    this.name = "SpotifyError";
    this.status = status;
    this.code = code;
  }
}

const inflightRefreshes = new Map<string, Promise<SpotifyTokenBundle | null>>();

export function getSpotifyConfig() {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  const redirectUri =
    process.env.SPOTIFY_REDIRECT_URI ||
    "http://127.0.0.1:3000/api/auth/callback";

  if (!clientId || !clientSecret) {
    throw new Error("Missing SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET");
  }

  return { clientId, clientSecret, redirectUri };
}

export function getSpotifyScopes(): string[] {
  return [
    "streaming",
    "user-read-email",
    "user-read-private",
    "user-read-playback-state",
    "user-modify-playback-state",
    "user-read-currently-playing",
    "user-library-read",
    "user-library-modify",
    "playlist-read-private",
    "playlist-read-collaborative",
  ];
}

export async function setSpotifyTokenCookies(bundle: SpotifyTokenBundle) {
  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === "production";

  cookieStore.set("cynth_sp_access", bundle.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 60 * 60,
  });

  cookieStore.set("cynth_sp_exp", String(bundle.expiresAt), {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  if (bundle.refreshToken) {
    cookieStore.set("cynth_sp_refresh", bundle.refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: 60 * 60 * 24 * 180,
    });
  }
}

export async function clearSpotifyTokenCookies() {
  const cookieStore = await cookies();
  cookieStore.delete("cynth_sp_access");
  cookieStore.delete("cynth_sp_refresh");
  cookieStore.delete("cynth_sp_exp");
}

async function refreshAccessToken(
  refreshToken: string
): Promise<SpotifyTokenBundle | null> {
  const existing = inflightRefreshes.get(refreshToken);
  if (existing) return existing;

  const task = (async (): Promise<SpotifyTokenBundle | null> => {
    try {
      const { clientId, clientSecret } = getSpotifyConfig();
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString(
        "base64"
      );

      const res = await fetch(`${SPOTIFY_ACCOUNTS_URL}/api/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
        cache: "no-store",
      });

      if (!res.ok) {
        return null;
      }

      const data = await res.json();
      const expiresInSec = Number(data.expires_in ?? 3600);
      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || refreshToken,
        expiresAt: Date.now() + expiresInSec * 1000,
      };
    } catch {
      return null;
    } finally {
      inflightRefreshes.delete(refreshToken);
    }
  })();

  inflightRefreshes.set(refreshToken, task);
  return task;
}

export async function getValidSpotifyAccessToken(options?: {
  persistCookie?: boolean;
}): Promise<string | null> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("cynth_sp_access")?.value;
  const refreshToken = cookieStore.get("cynth_sp_refresh")?.value;
  const expRaw = cookieStore.get("cynth_sp_exp")?.value;
  const expiresAt = expRaw ? Number(expRaw) : 0;

  const isFresh = Boolean(accessToken) && expiresAt > Date.now() + 60_000;

  if (isFresh && accessToken) {
    return accessToken;
  }

  if (!refreshToken) {
    return null;
  }

  const refreshed = await refreshAccessToken(refreshToken);
  if (!refreshed) {
    return null;
  }

  if (options?.persistCookie) {
    await setSpotifyTokenCookies(refreshed);
  }

  return refreshed.accessToken;
}

export async function saveSession(bundle: {
  access_token?: string;
  accessToken?: string;
  refresh_token?: string;
  refreshToken?: string;
  expires_in?: number;
  expiresAt?: number;
}) {
  const accessToken = bundle.accessToken ?? bundle.access_token;
  if (!accessToken) {
    throw new SpotifyError(
      "Missing access token in session payload",
      400,
      "INVALID_SESSION"
    );
  }

  const expiresAt =
    bundle.expiresAt ?? Date.now() + Number(bundle.expires_in ?? 3600) * 1000;

  await setSpotifyTokenCookies({
    accessToken,
    refreshToken: bundle.refreshToken ?? bundle.refresh_token,
    expiresAt,
  });
}

export async function userTokenFrom(
  cookieStoreOrRequest?: unknown
): Promise<string | null> {
  void cookieStoreOrRequest;
  return getValidSpotifyAccessToken({ persistCookie: true });
}

interface SpotifyFeedAlbum {
  id: string;
  uri: string;
  name: string;
  artists?: { name: string }[] | null;
  images?: { url: string }[] | null;
}

interface SpotifyFeedTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  artists?: { id: string; name: string }[] | null;
  album?: {
    id: string;
    name?: string;
    images?: { url: string }[] | null;
  } | null;
}

interface SpotifyNewReleasesResponse {
  albums?: {
    items?: SpotifyFeedAlbum[] | null;
  } | null;
}

interface SpotifyTopTracksResponse {
  items?: SpotifyFeedTrack[] | null;
}

export async function feedSections(options?: {
  accessToken?: string | null;
  limit?: number;
}) {
  const token =
    options?.accessToken ??
    (await getValidSpotifyAccessToken({ persistCookie: true }));

  if (!token) {
    return {
      authenticated: false,
      sections: [],
    };
  }

  const limit = Math.min(20, Math.max(1, options?.limit ?? 10));

  const [newReleasesRes, topTracksRes] = await Promise.all([
    fetch(`https://api.spotify.com/v1/browse/new-releases?limit=${limit}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }),
    fetch(`https://api.spotify.com/v1/me/top/tracks?limit=${limit}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }),
  ]);

  if (!newReleasesRes.ok) {
    throw new SpotifyError(
      "Failed to fetch Spotify new releases",
      newReleasesRes.status,
      "NEW_RELEASES_FAILED"
    );
  }
  if (!topTracksRes.ok) {
    throw new SpotifyError(
      "Failed to fetch Spotify top tracks",
      topTracksRes.status,
      "TOP_TRACKS_FAILED"
    );
  }

  const newReleasesJson: SpotifyNewReleasesResponse =
    await newReleasesRes.json();
  const topTracksJson: SpotifyTopTracksResponse = await topTracksRes.json();

  const newReleases = (newReleasesJson.albums?.items ?? []).map((album) => ({
    id: album.id,
    uri: album.uri,
    name: album.name,
    subtitle: (album.artists ?? []).map((artist) => artist.name).join(", "),
    image: album.images?.[0]?.url ?? null,
    type: "album",
  }));

  const topTracks = (topTracksJson.items ?? []).map((track) => ({
    id: track.id,
    uri: track.uri,
    name: track.name,
    durationMs: track.duration_ms,
    artists: (track.artists ?? []).map((artist) => ({
      id: artist.id,
      name: artist.name,
    })),
    album: {
      id: track.album?.id,
      name: track.album?.name ?? "",
      image: track.album?.images?.[0]?.url ?? null,
    },
    type: "track",
  }));

  return {
    authenticated: true,
    sections: [
      {
        id: "top-tracks",
        title: "Your Top Tracks",
        items: topTracks,
      },
      {
        id: "new-releases",
        title: "New Releases",
        items: newReleases,
      },
    ],
  };
}