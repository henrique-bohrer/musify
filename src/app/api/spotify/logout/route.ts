import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import {
  getVerifiedSessionFromRequest,
  verifyMutationSecurity,
  verifySameOriginRequest,
} from "@/lib/security/session";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
} from "@/lib/spotify/spotifyAuth";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Cookie",
};

export async function POST(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`sp-logout:${ip}`, {
    limit: 20,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  // Always enforce same-origin / Fetch Metadata protection against Logout CSRF
  const sameOrigin = verifySameOriginRequest(request);
  if (!sameOrigin.ok) {
    return NextResponse.json(
      { error: sameOrigin.reason },
      { status: 403, headers: rlHeaders }
    );
  }

  try {
    const session = getVerifiedSessionFromRequest(request);
    if (session) {
      const csrf = verifyMutationSecurity(request, session);
      if (!csrf.ok) {
        return NextResponse.json(
          { error: csrf.reason },
          { status: 403, headers: rlHeaders }
        );
      }
    }
  } catch (err) {
    if (!isSessionSecretConfigError(err)) {
      return NextResponse.json(
        { error: "Não foi possível validar a requisição." },
        { status: 403, headers: rlHeaders }
      );
    }
    // Even if session secret is misconfigured, allow same-origin logout to clear cookies safely
  }

  const response = NextResponse.json(
    { disconnected: true },
    { status: 200, headers: rlHeaders }
  );
  clearSpotifyCookie(response, SPOTIFY_TOKENS_COOKIE);
  clearSpotifyCookie(response, SPOTIFY_OAUTH_COOKIE);
  return response;
}
