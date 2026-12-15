import { NextResponse, type NextRequest } from "next/server";

const isDev = process.env.NODE_ENV !== "production";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PRIVATE_API_PREFIXES = [
  "/api/progress",
  "/api/bookmarks",
  "/api/playlists",
  "/api/session",
  "/api/spotify",
];

const API_CSP_HEADER = [
  "default-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64");
}

function buildPageCspHeader(nonce: string): string {
  // Strict per-request nonce CSP: eliminates 'unsafe-inline' from script-src in production.
  // 'strict-dynamic' allows trusted nonce scripts (Next.js bundles) to dynamically load
  // the official Spotify Web Playback SDK (https://sdk.scdn.co/spotify-player.js).
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://sdk.scdn.co${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob: https:",
    `connect-src 'self' https://api.spotify.com https://accounts.spotify.com https://*.spotify.com https://*.scdn.co https://*.spotifycdn.com https://*.akamaized.net wss://*.spotify.com${isDev ? " ws://127.0.0.1:* ws://localhost:*" : ""}`,
    "frame-src https://sdk.scdn.co https://open.spotify.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

function applySecurityHeaders(
  response: NextResponse,
  pathname: string,
  cspValue: string
): NextResponse {
  response.headers.set("Content-Security-Policy", cspValue);
  if (!isDev) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload"
    );
  }
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  );
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  response.headers.set("X-DNS-Prefetch-Control", "off");

  if (PRIVATE_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("Vary", "Cookie");
  }

  return response;
}

function getExpectedHost(request: NextRequest): string | null {
  if (process.env.VERCEL === "1") {
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim();
    if (forwardedHost) return forwardedHost;
  }
  return request.headers.get("host")?.trim() || request.nextUrl.host || null;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApiRoute = pathname.startsWith("/api/");

  // Reject path traversal / null bytes / encoded traversal attempts
  const rawUrl = request.url;
  if (
    rawUrl.includes("\0") ||
    /%00/i.test(rawUrl) ||
    /%2e%2e/i.test(rawUrl) ||
    pathname.includes("..") ||
    pathname.includes("\\")
  ) {
    return applySecurityHeaders(
      NextResponse.json(
        { error: "Requisição rejeitada por política de segurança." },
        { status: 400 }
      ),
      pathname,
      API_CSP_HEADER
    );
  }

  // Cross-origin & Fetch Metadata CSRF check on mutating API requests
  if (isApiRoute && MUTATING_METHODS.has(request.method)) {
    const secFetchSite = request.headers
      .get("sec-fetch-site")
      ?.trim()
      .toLowerCase();
    if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
      return applySecurityHeaders(
        NextResponse.json(
          { error: "Requisição cross-site bloqueada (CSRF)." },
          { status: 403 }
        ),
        pathname,
        API_CSP_HEADER
      );
    }

    const origin = request.headers.get("origin")?.trim();
    const host = getExpectedHost(request);
    if (origin) {
      if (origin.toLowerCase() === "null") {
        return applySecurityHeaders(
          NextResponse.json(
            { error: "Origem nula bloqueada (CSRF)." },
            { status: 403 }
          ),
          pathname,
          API_CSP_HEADER
        );
      }
      if (host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            return applySecurityHeaders(
              NextResponse.json(
                { error: "Origem cross-site bloqueada (CSRF)." },
                { status: 403 }
              ),
              pathname,
              API_CSP_HEADER
            );
          }
        } catch {
          return applySecurityHeaders(
            NextResponse.json(
              { error: "Cabeçalho Origin inválido." },
              { status: 400 }
            ),
            pathname,
            API_CSP_HEADER
          );
        }
      }
    }
  }

  if (isApiRoute) {
    const response = NextResponse.next();
    return applySecurityHeaders(response, pathname, API_CSP_HEADER);
  }

  // Generate fresh per-request CSP nonce and forward it to Next.js SSR
  const nonce = generateCspNonce();
  const pageCsp = buildPageCspHeader(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", pageCsp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  return applySecurityHeaders(response, pathname, pageCsp);
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico).*)"],
};
