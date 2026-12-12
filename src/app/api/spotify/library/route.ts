import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import {
  SPOTIFY_TOKENS_COOKIE,
  getValidSpotifyAccessToken,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";
import {
  mapSpotifyPlaylistSummary,
  mapSpotifyTrackToEnrichedItem,
  type RawSpotifyPlaylist,
  type RawSpotifyTrack,
} from "@/lib/spotify/spotifyMapper";

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`sp-lib:${ip}`, { limit: 30, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const auth = await getValidSpotifyAccessToken(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Conecte sua conta Spotify primeiro." },
      { status: 401, headers: rlHeaders }
    );
  }

  try {
    const headers = { Authorization: `Bearer ${auth.accessToken}` };
    const [playlistsRes, likedRes] = await Promise.all([
      fetch("https://api.spotify.com/v1/me/playlists?limit=30", {
        headers,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
      fetch("https://api.spotify.com/v1/me/tracks?limit=50", {
        headers,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
    ]);

    const warnings: string[] = [];
    if (!playlistsRes.ok) {
      warnings.push(
        `Playlists: Spotify retornou HTTP ${playlistsRes.status}.`
      );
    }
    if (!likedRes.ok) {
      warnings.push(
        `Músicas curtidas: Spotify retornou HTTP ${likedRes.status}.`
      );
    }

    const playlistsJson = playlistsRes.ok
      ? ((await playlistsRes.json()) as { items?: RawSpotifyPlaylist[] })
      : { items: [] };
    const likedJson = likedRes.ok
      ? ((await likedRes.json()) as { items?: Array<{ track?: RawSpotifyTrack }> })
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
