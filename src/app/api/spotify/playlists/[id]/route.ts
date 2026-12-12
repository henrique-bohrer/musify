import { NextResponse } from "next/server";
import { z } from "zod";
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
  mapSpotifyTrackToEnrichedItem,
  type RawSpotifyTrack,
} from "@/lib/spotify/spotifyMapper";

const spotifyPlaylistIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{10,40}$/, "ID de playlist Spotify inválido");

interface RawPlaylistItemEntry {
  item?: RawSpotifyTrack | null;
  track?: RawSpotifyTrack | null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`sp-pl:${ip}`, { limit: 40, windowMs: 60_000 });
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

  const { id } = await context.params;
  const parsed = spotifyPlaylistIdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Identificador de playlist inválido." },
      { status: 400, headers: rlHeaders }
    );
  }

  try {
    // Spotify Feb 2026 Web API migration: `/playlists/{id}/items` replaces deprecated `/tracks`
    const res = await fetch(
      `https://api.spotify.com/v1/playlists/${parsed.data}/items?limit=50&additional_types=track`,
      {
        headers: { Authorization: `Bearer ${auth.accessToken}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );

    if (!res.ok) {
      const errorMessage =
        res.status === 403
          ? "O Spotify (modo Development) restringiu acesso às faixas desta playlist (HTTP 403). Playlists criadas por você ou colaborativas costumam ser liberadas."
          : res.status === 404
            ? "Playlist não encontrada no Spotify."
            : `Spotify retornou HTTP ${res.status} ao carregar esta playlist.`;

      return NextResponse.json(
        { error: errorMessage },
        { status: res.status === 403 ? 403 : res.status === 404 ? 404 : 502, headers: rlHeaders }
      );
    }

    const data = (await res.json()) as {
      items?: RawPlaylistItemEntry[];
    };

    const tracks = (data.items ?? [])
      .map((entry) => mapSpotifyTrackToEnrichedItem(entry.item ?? entry.track))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    const response = NextResponse.json(
      { playlistId: parsed.data, tracks },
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
      { error: "Falha ao consultar playlist no Spotify." },
      { status: 502, headers: rlHeaders }
    );
  }
}
