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

/**
 * Provides a fresh short-lived access token strictly to same-origin requests
 * for the official Spotify Web Playback SDK `getOAuthToken` callback.
 */
export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`sp-token:${ip}`, { limit: 30, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  // Enforce same-origin fetch metadata check when provided by browsers
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return NextResponse.json(
      { error: "Acesso cross-site bloqueado." },
      { status: 403, headers: rlHeaders }
    );
  }

  const auth = await getValidSpotifyAccessToken(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Conta Spotify não conectada." },
      { status: 401, headers: rlHeaders }
    );
  }

  const response = NextResponse.json(
    { accessToken: auth.accessToken },
    {
      status: 200,
      headers: {
        ...rlHeaders,
        "Cache-Control": "no-store, max-age=0",
      },
    }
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
}
