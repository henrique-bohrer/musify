import crypto from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Server-only HMAC-signed session cookie + Double-Submit CSRF protection.
 * - NEVER imported into client bundles.
 * - Prevents cookie forgery, CSRF, and IDOR (userId is derived strictly from verified cookie).
 */

export const SESSION_COOKIE_NAME = "musify_session";
export const CSRF_COOKIE_NAME = "musify_csrf";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Ephemeral CSPRNG fallback when MUSIFY_SESSION_SECRET is not set in local dev
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString("hex");

function getSigningSecret(): string {
  const envSecret = process.env.MUSIFY_SESSION_SECRET;
  if (envSecret && envSecret.length >= 32) {
    return envSecret;
  }
  return EPHEMERAL_DEV_SECRET;
}

function hmacSign(payload: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface VerifiedSession {
  userId: string;
  csrfToken: string;
  issuedAt: number;
}

export function createSignedSessionToken(userId: string): {
  sessionToken: string;
  csrfToken: string;
} {
  const issuedAt = Math.floor(Date.now() / 1000);
  const csrfToken = crypto.randomBytes(24).toString("base64url");
  const payload = `${userId}.${issuedAt}.${csrfToken}`;
  const sig = hmacSign(payload);
  return {
    sessionToken: `${payload}.${sig}`,
    csrfToken,
  };
}

export function verifySignedSessionToken(
  token: string | undefined
): VerifiedSession | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;

  const [userId, issuedAtRaw, csrfToken, signature] = parts;
  if (!userId || !issuedAtRaw || !csrfToken || !signature) return null;
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(userId)) return null;

  const issuedAt = Number(issuedAtRaw);
  if (!Number.isInteger(issuedAt)) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - issuedAt > SESSION_TTL_SECONDS || issuedAt > nowSec + 60) {
    return null;
  }

  const payload = `${userId}.${issuedAtRaw}.${csrfToken}`;
  const expectedSig = hmacSign(payload);
  if (!timingSafeEqualStr(signature, expectedSig)) {
    return null;
  }

  return { userId, csrfToken, issuedAt };
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        // Ignore malformed percent-encoding gracefully instead of throwing URIError (HTTP 500 DoS)
        result[key] = "";
      }
    }
  }
  return result;
}

export function getVerifiedSessionFromRequest(
  request: Request
): VerifiedSession | null {
  const cookies = parseCookies(request.headers.get("cookie"));
  return verifySignedSessionToken(cookies[SESSION_COOKIE_NAME]);
}

export function attachSessionCookies(
  response: NextResponse,
  sessionToken: string,
  csrfToken: string
): void {
  const isProd = process.env.NODE_ENV === "production";

  response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  response.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false, // Readable by same-origin client JS for double-submit x-csrf-token header
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

/**
 * Validates Origin/Referer AND double-submit CSRF token bound to the HMAC session.
 */
export function verifyMutationSecurity(
  request: Request,
  session: VerifiedSession
): { ok: true } | { ok: false; reason: string } {
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host");
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");

  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return { ok: false, reason: "Origem não autorizada (proteção CSRF)." };
      }
    } catch {
      return { ok: false, reason: "Cabeçalho Origin inválido." };
    }
  } else if (referer && host) {
    try {
      const refererHost = new URL(referer).host;
      if (refererHost !== host) {
        return { ok: false, reason: "Referer não autorizado (proteção CSRF)." };
      }
    } catch {
      return { ok: false, reason: "Cabeçalho Referer inválido." };
    }
  }

  const csrfHeader = request.headers.get("x-csrf-token")?.trim() ?? "";
  if (!csrfHeader || !timingSafeEqualStr(csrfHeader, session.csrfToken)) {
    return { ok: false, reason: "Token CSRF ausente ou inválido." };
  }

  return { ok: true };
}

/**
 * Safe JSON parser with strict body size limit (anti-DoS) and safe error handling.
 */
export async function parseSafeJsonBody(
  request: Request,
  maxBytes = 16_384
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    return { ok: false, status: 413, error: "Payload excede o tamanho máximo permitido." };
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { ok: false, status: 415, error: "Content-Type deve ser application/json." };
  }

  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      return { ok: false, status: 413, error: "Payload excede o tamanho máximo permitido." };
    }
    const parsed: unknown = JSON.parse(raw);
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: "JSON malformado." };
  }
}
