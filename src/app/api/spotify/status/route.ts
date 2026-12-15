import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import { resolveSafeMediaUrl, sanitizeText } from "@/lib/security/sanitize";
import {
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
  getSpotifyConfig,
  getValidSpotifyAccessToken,
  hasSpotifyCookie,
  readBoundedJson,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Cookie",
};

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`sp-status:${ip}`, {
    limit: 60,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const { configured } = getSpotifyConfig(request.url);
  if (!configured) {
    return NextResponse.json(
      { configured: false, connected: false },
      { status: 200, headers: rlHeaders }
    );
  }

  let auth: Awaited<ReturnType<typeof getValidSpotifyAccessToken>> = null;
  try {
    auth = await getValidSpotifyAccessToken(request);
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.json(
        {
          configured: true,
          connected: false,
          apiError:
            "Serviço de autenticação temporariamente indisponível por configuração de segurança.",
        },
        { status: 503, headers: rlHeaders }
      );
    }
    auth = null;
  }

  if (!auth) {
    const res = NextResponse.json(
      { configured: true, connected: false },
      { status: 200, headers: rlHeaders }
    );
    if (hasSpotifyCookie(request, SPOTIFY_TOKENS_COOKIE)) {
      clearSpotifyCookie(res, SPOTIFY_TOKENS_COOKIE);
    }
    return res;
  }

  try {
    const meRes = await fetch("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });

    if (!meRes.ok) {
      const apiError =
        meRes.status === 403
          ? "Não foi possível autorizar o acesso à conta Spotify."
          : "Não foi possível validar sua sessão Spotify. Tente reconectar.";
      const res = NextResponse.json(
        { configured: true, connected: false, apiError },
        { status: 200, headers: rlHeaders }
      );
      if (meRes.status === 401) {
        clearSpotifyCookie(res, SPOTIFY_TOKENS_COOKIE);
      }
      return res;
    }

    const me = await readBoundedJson<{
      display_name?: string;
      product?: string;
      images?: Array<{ url?: string }>;
    }>(meRes, 131_072);

    if (!me) {
      return NextResponse.json(
        {
          configured: true,
          connected: false,
          apiError: "Resposta inválida ao consultar perfil do Spotify.",
        },
        { status: 200, headers: rlHeaders }
      );
    }

    const rawProduct =
      typeof me.product === "string" && me.product.trim()
        ? sanitizeText(me.product, 20)
        : "conectado";
    // Spotify Feb 2026 removed `product` from GET /v1/me in Development Mode;
    // do not assume Free when omitted — let the Web Playback SDK validate eligibility.
    const isFreeExplicit =
      rawProduct.toLowerCase() === "free" || rawProduct.toLowerCase() === "open";

    const response = NextResponse.json(
      {
        configured: true,
        connected: true,
        profile: {
          displayName: sanitizeText(me.display_name ?? "Usuário Spotify", 80),
          product: rawProduct,
          isPremium: !isFreeExplicit,
          imageUrl: resolveSafeMediaUrl(
            me.images?.[0]?.url,
            "/media/covers/default.svg"
          ),
        },
      },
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
      {
        configured: true,
        connected: false,
        apiError: "Não foi possível contatar o Spotify. Verifique sua conexão.",
      },
      { status: 200, headers: rlHeaders }
    );
  }
}
