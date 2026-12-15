import { NextResponse } from "next/server";
import { z } from "zod";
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
  mapSpotifyTrackToEnrichedItem,
  type RawSpotifyTrack,
} from "@/lib/spotify/spotifyMapper";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Cookie",
};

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
  const rl = await checkRateLimit(`sp-pl:${ip}`, {
    limit: 40,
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
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );

    if (!res.ok) {
      if (res.status === 401) {
        const expiredRes = NextResponse.json(
          { error: "Sessão Spotify expirada. Reconecte sua conta." },
          { status: 401, headers: rlHeaders }
        );
        clearSpotifyCookie(expiredRes, SPOTIFY_TOKENS_COOKIE);
        return expiredRes;
      }

      const errorMessage =
        res.status === 403
          ? "O Spotify restringiu o acesso às faixas desta playlist. Playlists criadas por você ou colaborativas costumam ficar disponíveis."
          : res.status === 404
            ? "Playlist não encontrada no Spotify."
            : "Não foi possível carregar as faixas desta playlist no Spotify.";

      return NextResponse.json(
        { error: errorMessage },
        {
          status: res.status === 403 ? 403 : res.status === 404 ? 404 : 502,
          headers: rlHeaders,
        }
      );
    }

    const data = await readBoundedJson<{
      items?: RawPlaylistItemEntry[];
    }>(res, 2 * 1024 * 1024);

    if (!data) {
      return NextResponse.json(
        { error: "Resposta inválida ao consultar playlist no Spotify." },
        { status: 502, headers: rlHeaders }
      );
    }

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
