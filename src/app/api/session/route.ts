import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import {
  attachSessionCookies,
  createSignedSessionToken,
  getVerifiedSessionFromRequest,
} from "@/lib/security/session";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
};

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`session:${ip}`, {
    limit: 30,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas requisições. Tente novamente em instantes." },
      { status: 429, headers: rlHeaders }
    );
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return NextResponse.json(
      { error: "Acesso cross-site bloqueado." },
      { status: 403, headers: rlHeaders }
    );
  }

  try {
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
    const newUserId = `usr_${crypto.randomBytes(12).toString("hex")}`;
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
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.json(
        {
          error:
            "Serviço de sessão temporariamente indisponível por configuração de segurança.",
        },
        { status: 503, headers: rlHeaders }
      );
    }
    return NextResponse.json(
      { error: "Não foi possível inicializar a sessão." },
      { status: 500, headers: rlHeaders }
    );
  }
}
