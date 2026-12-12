import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import {
  attachSessionCookies,
  createSignedSessionToken,
  getVerifiedSessionFromRequest,
} from "@/lib/security/session";

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`session:${ip}`, { limit: 30, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas requisições. Tente novamente em instantes." },
      { status: 429, headers: rlHeaders }
    );
  }

  const existing = getVerifiedSessionFromRequest(request);
  if (existing) {
    return NextResponse.json(
      {
        authenticated: true,
        userId: existing.userId,
        csrfToken: existing.csrfToken,
      },
      { status: 200, headers: rlHeaders }
    );
  }

  // Issue a new unique anonymous user session with HMAC-signed HttpOnly cookie
  const newUserId = `usr_${crypto.randomBytes(10).toString("hex")}`;
  const { sessionToken, csrfToken } = createSignedSessionToken(newUserId);

  const response = NextResponse.json(
    {
      authenticated: true,
      userId: newUserId,
      csrfToken,
    },
    { status: 200, headers: rlHeaders }
  );

  attachSessionCookies(response, sessionToken, csrfToken);
  return response;
}
