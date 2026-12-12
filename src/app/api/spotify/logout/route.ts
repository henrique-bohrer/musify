import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import {
  getVerifiedSessionFromRequest,
  verifyMutationSecurity,
} from "@/lib/security/session";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
} from "@/lib/spotify/spotifyAuth";

export async function POST(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`sp-logout:${ip}`, { limit: 20, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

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

  const response = NextResponse.json(
    { disconnected: true },
    { status: 200, headers: rlHeaders }
  );
  clearSpotifyCookie(response, SPOTIFY_TOKENS_COOKIE);
  clearSpotifyCookie(response, SPOTIFY_OAUTH_COOKIE);
  return response;
}
