import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_SCOPES,
  generatePkcePair,
  getSpotifyConfig,
  setEncryptedCookie,
} from "@/lib/spotify/spotifyAuth";

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`sp-login:${ip}`, { limit: 20, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de login. Aguarde um minuto." },
      { status: 429, headers: rlHeaders }
    );
  }

  const { configured, clientId, redirectUri } = getSpotifyConfig(request.url);
  if (!configured) {
    return NextResponse.redirect(
      new URL("/spotify?error=not_configured", request.url)
    );
  }

  // Ensure the OAuth cookie is set on the EXACT same host as SPOTIFY_REDIRECT_URI
  // (prevents localhost vs 127.0.0.1 cookie mismatch causing invalid_state on callback)
  try {
    const redirectUrl = new URL(redirectUri);
    const requestHost = request.headers.get("host") ?? "";
    if (requestHost && requestHost !== redirectUrl.host) {
      return NextResponse.redirect(
        `${redirectUrl.origin}/api/spotify/login`
      );
    }
  } catch {
    // Proceed with default origin if redirectUri parsing fails
  }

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
    `https://accounts.spotify.com/authorize?${params.toString()}`
  );
  setEncryptedCookie(
    response,
    SPOTIFY_OAUTH_COOKIE,
    { state, codeVerifier, createdAt: Date.now() },
    600 // 10 minutes TTL
  );
  return response;
}
