import crypto from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Server-only Spotify OAuth 2.0 + PKCE & AES-256-GCM encrypted HttpOnly cookie manager.
 * - NEVER imported into client bundles.
 * - Tokens are encrypted at rest inside cookies using AES-256-GCM authenticated encryption.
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

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const secret = process.env.MUSIFY_SESSION_SECRET || process.env.SPOTIFY_CLIENT_SECRET;
  if (secret && secret.length >= 16) {
    return crypto.createHash("sha256").update(secret).digest();
  }
  return EPHEMERAL_FALLBACK_KEY;
}

function cleanEnvValue(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

export function getSpotifyConfig(requestUrl?: string) {
  const clientId = cleanEnvValue(process.env.SPOTIFY_CLIENT_ID);
  const clientSecret = cleanEnvValue(process.env.SPOTIFY_CLIENT_SECRET);

  let redirectUri = cleanEnvValue(process.env.SPOTIFY_REDIRECT_URI).replace(
    /\/+$/,
    ""
  );
  // Guard against invalid double-subdomain TLS cert on Vercel (www.<app>.vercel.app -> <app>.vercel.app)
  if (redirectUri) {
    try {
      const parsed = new URL(redirectUri);
      if (/^www\.[^.]+\.vercel\.app$/i.test(parsed.hostname)) {
        parsed.hostname = parsed.hostname.replace(/^www\./i, "");
      }
      redirectUri = parsed.toString().replace(/\/+$/, "");
    } catch {
      // Keep original string if malformed
    }
  }
  if (!redirectUri) {
    const vercelHost =
      process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
      process.env.VERCEL_URL?.trim();
    if (vercelHost) {
      redirectUri = `https://${vercelHost}/api/spotify/callback`;
    } else if (requestUrl) {
      try {
        const u = new URL(requestUrl);
        redirectUri =
          u.hostname === "localhost"
            ? `http://127.0.0.1:${u.port || "3000"}/api/spotify/callback`
            : `${u.origin}/api/spotify/callback`;
      } catch {
        redirectUri = "http://127.0.0.1:3000/api/spotify/callback";
      }
    } else {
      redirectUri = "http://127.0.0.1:3000/api/spotify/callback";
    }
  }

  return {
    configured: clientId.length > 0 && clientSecret.length > 0,
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function encryptJsonCookie(payload: unknown): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptJsonCookie<T>(raw: string | undefined): T | null {
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;

  try {
    const [ivB64, tagB64, dataB64] = parts;
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivB64, "base64url")
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString("utf8")) as T;
  } catch {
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

export function generatePkcePair(): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const state = crypto.randomBytes(24).toString("base64url");
  const codeVerifier = crypto.randomBytes(48).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { state, codeVerifier, codeChallenge };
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
  response.cookies.set(name, encryptJsonCookie(value), {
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
  });
}

export function getSpotifyTokensFromRequest(
  request: Request
): SpotifyTokenBundle | null {
  const raw = parseCookieValue(request.headers.get("cookie"), SPOTIFY_TOKENS_COOKIE);
  const parsed = decryptJsonCookie<SpotifyTokenBundle>(raw);
  if (
    !parsed ||
    typeof parsed.accessToken !== "string" ||
    typeof parsed.expiresAt !== "number"
  ) {
    return null;
  }
  return parsed;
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
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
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
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;

    const refreshedBundle: SpotifyTokenBundle = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || bundle.refreshToken,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };

    return { accessToken: refreshedBundle.accessToken, refreshedBundle };
  } catch {
    return null;
  }
}

export function timingSafeStateEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
