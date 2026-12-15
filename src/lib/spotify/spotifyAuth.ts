import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getSpotifyCookieEncryptionKey,
  isSessionSecretConfigError,
} from "@/lib/security/secret";

/**
 * Server-only Spotify OAuth 2.0 + PKCE & AES-256-GCM encrypted HttpOnly cookie manager.
 * - NEVER imported into client bundles.
 * - Uses domain-separated 256-bit key derived exclusively from MUSIFY_SESSION_SECRET via HKDF-SHA256.
 * - NEVER falls back to SPOTIFY_CLIENT_SECRET or silent ephemeral keys in production.
 * - Tokens are encrypted at rest inside cookies using AES-256-GCM with 12-byte CSPRNG IV,
 *   enforced 16-byte authentication tag, and cookie-name AAD binding (prevents cookie swapping).
 */

export const SPOTIFY_OAUTH_COOKIE = "musify_spotify_oauth";
export const SPOTIFY_TOKENS_COOKIE = "musify_spotify_tokens";

export const SPOTIFY_SCOPES = [
  "streaming",
  "user-read-email",
  "user-read-private",
  "user-library-read",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-read-playback-state",
  "user-modify-playback-state",
].join(" ");

const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const OAUTH_STATE_TTL_MS = 10 * 60_000;
const MAX_CONSUMED_STATES = 2000;

// Short-lived per-instance replay guard for consumed OAuth state hashes (defense-in-depth)
const consumedOAuthStates = new Map<string, number>();

export function getEncryptionKey(): Buffer {
  return getSpotifyCookieEncryptionKey();
}

function cleanEnvValue(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL === "1" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.VERCEL_ENV === "preview"
  );
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "127.0.0.1" || lower === "localhost" || lower === "::1";
}

function validateRedirectUri(raw: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

    // Guard against invalid double-subdomain TLS cert on Vercel (www.<app>.vercel.app -> <app>.vercel.app)
    if (/^www\.[^.]+\.vercel\.app$/i.test(parsed.hostname)) {
      parsed.hostname = parsed.hostname.replace(/^www\./i, "");
    }

    // Require HTTPS in production unless running locally on loopback (e.g. `next start` on 127.0.0.1)
    if (
      isProductionRuntime() &&
      parsed.protocol !== "https:" &&
      !isLocalHostname(parsed.hostname)
    ) {
      return null;
    }

    if (!parsed.pathname.endsWith("/api/spotify/callback")) {
      return null;
    }

    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getSpotifyConfig(requestUrl?: string) {
  const clientId = cleanEnvValue(process.env.SPOTIFY_CLIENT_ID);
  const clientSecret = cleanEnvValue(process.env.SPOTIFY_CLIENT_SECRET);

  const rawEnvRedirect = cleanEnvValue(process.env.SPOTIFY_REDIRECT_URI).replace(
    /\/+$/,
    ""
  );
  let redirectUri = validateRedirectUri(rawEnvRedirect) ?? "";

  if (!redirectUri) {
    const vercelHost =
      cleanEnvValue(process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
      cleanEnvValue(process.env.VERCEL_URL);
    if (vercelHost) {
      redirectUri =
        validateRedirectUri(`https://${vercelHost}/api/spotify/callback`) ?? "";
    } else if (!isProductionRuntime() && requestUrl) {
      // Only allow request-derived local loopback origin outside production
      try {
        const u = new URL(requestUrl);
        if (isLocalHostname(u.hostname)) {
          const port = u.port || "3000";
          redirectUri = `http://127.0.0.1:${port}/api/spotify/callback`;
        }
      } catch {
        // Ignore malformed request URL
      }
    }
  }

  return {
    configured:
      clientId.length > 0 && clientSecret.length > 0 && redirectUri.length > 0,
    clientId,
    clientSecret,
    redirectUri,
  };
}

/**
 * Resolves a trusted application origin for OAuth redirects.
 * Prevents open redirects / Host header injection by preferring the validated redirectUri origin.
 */
export function getTrustedAppOrigin(
  redirectUri: string,
  fallbackRequestUrl?: string
): string {
  if (redirectUri) {
    try {
      return new URL(redirectUri).origin;
    } catch {
      // Fallback below
    }
  }
  const vercelHost =
    cleanEnvValue(process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    cleanEnvValue(process.env.VERCEL_URL);
  if (vercelHost) {
    return `https://${vercelHost}`;
  }
  if (fallbackRequestUrl) {
    try {
      const parsed = new URL(fallbackRequestUrl);
      if (isLocalHostname(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // Fallback below
    }
  }
  return "http://127.0.0.1:3000";
}

export function encryptJsonCookie(payload: unknown, aad?: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"));
  }
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptJsonCookie<T>(
  raw: string | undefined,
  aad?: string
): T | null {
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;

  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) return null;

  // Fail closed when MUSIFY_SESSION_SECRET is missing/invalid in production
  const key = getEncryptionKey();

  try {
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const ciphertext = Buffer.from(dataB64, "base64url");

    // Enforce exact IV (96-bit) and Auth Tag (128-bit) lengths to prevent GCM tag truncation
    if (
      iv.length !== IV_LENGTH_BYTES ||
      tag.length !== AUTH_TAG_LENGTH_BYTES ||
      ciphertext.length === 0
    ) {
      return null;
    }

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    if (aad) {
      decipher.setAAD(Buffer.from(aad, "utf8"));
    }
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plain.toString("utf8")) as T;
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      throw err;
    }
    return null;
  }
}

export function parseCookieValue(
  cookieHeader: string | null,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function hasSpotifyCookie(request: Request, name: string): boolean {
  return parseCookieValue(request.headers.get("cookie"), name) !== undefined;
}

export function generatePkcePair(): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  // 256-bit state & 384-bit PKCE verifier (64 base64url chars, RFC 7636 compliant)
  const state = crypto.randomBytes(32).toString("base64url");
  const codeVerifier = crypto.randomBytes(48).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { state, codeVerifier, codeChallenge };
}

/**
 * Single-use OAuth state replay guard (defense-in-depth against parallel/replayed callback requests).
 */
export function consumeOAuthStateOnce(state: string): boolean {
  const now = Date.now();
  for (const [hash, expiresAt] of consumedOAuthStates.entries()) {
    if (expiresAt <= now) {
      consumedOAuthStates.delete(hash);
    }
  }
  const stateHash = crypto.createHash("sha256").update(state).digest("hex");
  if (consumedOAuthStates.has(stateHash)) {
    return false;
  }
  if (consumedOAuthStates.size >= MAX_CONSUMED_STATES) {
    const oldest = consumedOAuthStates.keys().next().value;
    if (oldest) consumedOAuthStates.delete(oldest);
  }
  consumedOAuthStates.set(stateHash, now + OAUTH_STATE_TTL_MS);
  return true;
}

export function resetConsumedOAuthStatesForTesting(): void {
  consumedOAuthStates.clear();
}

export interface SpotifyTokenBundle {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
}

export interface SpotifyOAuthPending {
  state: string;
  codeVerifier: string;
  createdAt: number;
}

export function setEncryptedCookie(
  response: NextResponse,
  name: string,
  value: unknown,
  maxAgeSeconds: number
): void {
  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(name, encryptJsonCookie(value, name), {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearSpotifyCookie(response: NextResponse, name: string): void {
  response.cookies.set(name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
}

export function getSpotifyTokensFromRequest(
  request: Request
): SpotifyTokenBundle | null {
  const raw = parseCookieValue(
    request.headers.get("cookie"),
    SPOTIFY_TOKENS_COOKIE
  );
  if (!raw) return null;
  const parsed = decryptJsonCookie<SpotifyTokenBundle>(
    raw,
    SPOTIFY_TOKENS_COOKIE
  );
  if (
    !parsed ||
    typeof parsed.accessToken !== "string" ||
    parsed.accessToken.length === 0 ||
    typeof parsed.refreshToken !== "string" ||
    typeof parsed.expiresAt !== "number" ||
    !Number.isFinite(parsed.expiresAt)
  ) {
    return null;
  }
  return parsed;
}

/**
 * Safely reads a JSON response body with a strict upper byte bound (anti-DoS).
 */
export async function readBoundedJson<T>(
  res: Response,
  maxBytes = 2 * 1024 * 1024
): Promise<T | null> {
  const contentLength = res.headers.get("content-length");
  if (contentLength) {
    const len = Number(contentLength);
    if (Number.isFinite(len) && len > maxBytes) {
      return null;
    }
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return null;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * Ensures we have a fresh Spotify access token, transparently refreshing if within 60s of expiry.
 */
export async function getValidSpotifyAccessToken(request: Request): Promise<{
  accessToken: string;
  refreshedBundle?: SpotifyTokenBundle;
} | null> {
  const bundle = getSpotifyTokensFromRequest(request);
  if (!bundle) return null;

  // Still valid for >60s
  if (Date.now() < bundle.expiresAt - 60_000) {
    return { accessToken: bundle.accessToken };
  }

  if (!bundle.refreshToken) return null;
  const { configured, clientId, clientSecret } = getSpotifyConfig();
  if (!configured) return null;

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString(
      "base64"
    );
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: bundle.refreshToken,
    });

    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = await readBoundedJson<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    }>(res, 65_536);
    if (!data?.access_token) return null;

    const expiresInSec =
      typeof data.expires_in === "number" &&
      Number.isFinite(data.expires_in) &&
      data.expires_in > 0 &&
      data.expires_in <= 86400
        ? data.expires_in
        : 3600;

    const refreshedBundle: SpotifyTokenBundle = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || bundle.refreshToken,
      expiresAt: Date.now() + expiresInSec * 1000,
    };

    return { accessToken: refreshedBundle.accessToken, refreshedBundle };
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      throw err;
    }
    return null;
  }
}

export function timingSafeStateEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
