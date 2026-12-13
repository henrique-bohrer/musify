import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { resolveSafeMediaUrl, sanitizeText } from "@/lib/security/sanitize";
import {
  SPOTIFY_TOKENS_COOKIE,
  getSpotifyConfig,
  getValidSpotifyAccessToken,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`sp-status:${ip}`, { limit: 60, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const { configured, clientId, clientSecret, redirectUri } = getSpotifyConfig(request.url);
  if (!configured) {
    return NextResponse.json(
      {
        configured: false,
        connected: false,
        redirectUri,
        missing: {
          clientId: clientId.length === 0,
          clientSecret: clientSecret.length === 0,
        },
      },
      { status: 200, headers: rlHeaders }
    );
  }

  const auth = await getValidSpotifyAccessToken(request);
  if (!auth) {
    return NextResponse.json(
      { configured: true, connected: false, redirectUri },
      { status: 200, headers: rlHeaders }
    );
  }

  try {
    const meRes = await fetch("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });

    if (!meRes.ok) {
      const apiError =
        meRes.status === 403
          ? "O Spotify retornou HTTP 403: adicione o e-mail da sua conta em Settings → User Management no Spotify Developer Dashboard."
          : `O Spotify retornou HTTP ${meRes.status} ao validar seu perfil. Tente reconectar.`;
      return NextResponse.json(
        { configured: true, connected: false, redirectUri, apiError },
        { status: 200, headers: rlHeaders }
      );
    }

    const me = (await meRes.json()) as {
      display_name?: string;
      product?: string;
      images?: Array<{ url?: string }>;
    };

    const rawProduct = typeof me.product === "string" && me.product.trim()
      ? sanitizeText(me.product, 20)
      : "conectado";
    // Spotify Feb 2026 removed `product` from GET /v1/me in Development Mode;
    // do not assume Free when omitted — let the Web Playback SDK validate eligibility.
    const isFreeExplicit = rawProduct.toLowerCase() === "free" || rawProduct.toLowerCase() === "open";

    const response = NextResponse.json(
      {
        configured: true,
        connected: true,
        redirectUri,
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
        redirectUri,
        apiError: "Não foi possível contatar a API do Spotify. Verifique sua conexão.",
      },
      { status: 200, headers: rlHeaders }
    );
  }
}
