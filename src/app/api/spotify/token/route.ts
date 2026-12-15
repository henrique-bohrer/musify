import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import { verifySameOriginRequest } from "@/lib/security/session";
import {
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
  getValidSpotifyAccessToken,
  hasSpotifyCookie,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
};

/**
 * Provides a fresh short-lived access token strictly to same-origin non-navigation requests
 * for the official Spotify Web Playback SDK `getOAuthToken` callback.
 */
export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`sp-token:${ip}`, {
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

  // Block direct top-level browser navigations and cross-site requests to the token endpoint
  const secFetchMode = request.headers.get("sec-fetch-mode")?.trim().toLowerCase();
  if (secFetchMode === "navigate") {
    return NextResponse.json(
      { error: "Acesso direto por navegação bloqueado." },
      { status: 403, headers: rlHeaders }
    );
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin") {
    return NextResponse.json(
      { error: "Acesso cross-site bloqueado." },
      { status: 403, headers: rlHeaders }
    );
  }

  const sameOrigin = verifySameOriginRequest(request);
  if (!sameOrigin.ok) {
    return NextResponse.json(
      { error: sameOrigin.reason },
      { status: 403, headers: rlHeaders }
    );
  }

  try {
    const auth = await getValidSpotifyAccessToken(request);
    if (!auth) {
      const unauthRes = NextResponse.json(
        { error: "Conta Spotify não conectada." },
        { status: 401, headers: rlHeaders }
      );
      if (hasSpotifyCookie(request, SPOTIFY_TOKENS_COOKIE)) {
        clearSpotifyCookie(unauthRes, SPOTIFY_TOKENS_COOKIE);
      }
      return unauthRes;
    }

    const response = NextResponse.json(
      { accessToken: auth.accessToken },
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
    return NextResponse.json(
      { error: "Não foi possível obter credenciais do player Spotify." },
      { status: 500, headers: rlHeaders }
    );
  }
}
