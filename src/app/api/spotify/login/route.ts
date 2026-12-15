import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import { getCanonicalRequestHost } from "@/lib/security/session";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_SCOPES,
  generatePkcePair,
  getSpotifyConfig,
  getTrustedAppOrigin,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
};

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`sp-login:${ip}`, {
    limit: 20,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_NO_STORE_HEADERS };

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de login. Aguarde um minuto." },
      { status: 429, headers: rlHeaders }
    );
  }

  const { configured, clientId, redirectUri } = getSpotifyConfig(request.url);
  const appOrigin = getTrustedAppOrigin(redirectUri, request.url);

  if (!configured) {
    return NextResponse.redirect(`${appOrigin}/spotify?error=not_configured`, {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  // Ensure the OAuth cookie is set on the EXACT same host as SPOTIFY_REDIRECT_URI
  // (prevents localhost vs 127.0.0.1 cookie mismatch causing invalid_state on callback)
  try {
    const redirectUrl = new URL(redirectUri);
    const requestHost = getCanonicalRequestHost(request) ?? "";
    if (requestHost && requestHost !== redirectUrl.host) {
      return NextResponse.redirect(`${redirectUrl.origin}/api/spotify/login`, {
        headers: PRIVATE_NO_STORE_HEADERS,
      });
    }
  } catch {
    return NextResponse.redirect(`${appOrigin}/spotify?error=not_configured`, {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  try {
    const { state, codeVerifier, codeChallenge } = generatePkcePair();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      scope: SPOTIFY_SCOPES,
      redirect_uri: redirectUri,
      state,
      code_challenge_method: "S256",
      code_challenge: codeChallenge,
      show_dialog: "true",
    });

    const response = NextResponse.redirect(
      `https://accounts.spotify.com/authorize?${params.toString()}`,
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
    setEncryptedCookie(
      response,
      SPOTIFY_OAUTH_COOKIE,
      { state, codeVerifier, createdAt: Date.now() },
      600 // 10 minutes TTL
    );
    return response;
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.redirect(
        `${appOrigin}/spotify?error=service_unavailable`,
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }
    return NextResponse.redirect(`${appOrigin}/spotify?error=oauth_error`, {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }
}
