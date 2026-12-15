import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import {
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
  getValidSpotifyAccessToken,
  hasSpotifyCookie,
  readBoundedJson,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";
import {
  mapSpotifyPlaylistSummary,
  mapSpotifyTrackToEnrichedItem,
  type RawSpotifyPlaylist,
  type RawSpotifyTrack,
} from "@/lib/spotify/spotifyMapper";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Cookie",
};

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`sp-lib:${ip}`, {
    limit: 30,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  let auth: Awaited<ReturnType<typeof getValidSpotifyAccessToken>> = null;
  try {
    auth = await getValidSpotifyAccessToken(request);
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.json(
        {
          error:
            "Serviço de autenticação temporariamente indisponível por configuração de segurança.",
        },
        { status: 503, headers: rlHeaders }
      );
    }
    auth = null;
  }

  if (!auth) {
    const res = NextResponse.json(
      { error: "Conecte sua conta Spotify primeiro." },
      { status: 401, headers: rlHeaders }
    );
    if (hasSpotifyCookie(request, SPOTIFY_TOKENS_COOKIE)) {
      clearSpotifyCookie(res, SPOTIFY_TOKENS_COOKIE);
    }
    return res;
  }

  try {
    const headers = { Authorization: `Bearer ${auth.accessToken}` };
    const [playlistsRes, likedRes] = await Promise.all([
      fetch("https://api.spotify.com/v1/me/playlists?limit=30", {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
      fetch("https://api.spotify.com/v1/me/tracks?limit=50", {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
    ]);

    if (playlistsRes.status === 401 && likedRes.status === 401) {
      const expiredRes = NextResponse.json(
        { error: "Sessão Spotify expirada. Reconecte sua conta." },
        { status: 401, headers: rlHeaders }
      );
      clearSpotifyCookie(expiredRes, SPOTIFY_TOKENS_COOKIE);
      return expiredRes;
    }

    const warnings: string[] = [];
    if (!playlistsRes.ok) {
      warnings.push("Não foi possível carregar suas playlists do Spotify.");
    }
    if (!likedRes.ok) {
      warnings.push("Não foi possível carregar suas músicas curtidas do Spotify.");
    }

    const playlistsJson = playlistsRes.ok
      ? (await readBoundedJson<{ items?: RawSpotifyPlaylist[] }>(
          playlistsRes,
          2 * 1024 * 1024
        )) ?? { items: [] }
      : { items: [] };
    const likedJson = likedRes.ok
      ? (await readBoundedJson<{
          items?: Array<{ track?: RawSpotifyTrack }>;
        }>(likedRes, 2 * 1024 * 1024)) ?? { items: [] }
      : { items: [] };

    const playlists = (playlistsJson.items ?? [])
      .map(mapSpotifyPlaylistSummary)
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    const likedTracks = (likedJson.items ?? [])
      .map((entry) => mapSpotifyTrackToEnrichedItem(entry.track))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    const response = NextResponse.json(
      { playlists, likedTracks, warnings },
      { status: 200, headers: rlHeaders }
    );

    if (auth.refreshedBundle) {
      setEncryptedCookie(
        response,
        SPOTIFY_TOKENS_COOKIE,
        auth.refreshedBundle,
        60 * 60 * 24 * 30
      );
    }
    return response;
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar sua biblioteca do Spotify." },
      { status: 502, headers: rlHeaders }
    );
  }
}
