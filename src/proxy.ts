import { NextResponse, type NextRequest } from "next/server";

const isDev = process.env.NODE_ENV !== "production";

const CSP_HEADER = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://sdk.scdn.co${isDev ? " 'unsafe-eval'" : ""}`,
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

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PRIVATE_API_PREFIXES = [
  "/api/progress",
  "/api/bookmarks",
  "/api/playlists",
  "/api/session",
  "/api/spotify",
];

function applySecurityHeaders(response: NextResponse, pathname: string): NextResponse {
  response.headers.set("Content-Security-Policy", CSP_HEADER);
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
  }

  return response;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
      pathname
    );
  }

  // Cross-origin check on mutating API requests
  if (pathname.startsWith("/api/") && MUTATING_METHODS.has(request.method)) {
    const origin = request.headers.get("origin");
    const host =
      request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      request.headers.get("host");
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          return applySecurityHeaders(
            NextResponse.json(
              { error: "Origem cross-site bloqueada (CSRF)." },
              { status: 403 }
            ),
            pathname
          );
        }
      } catch {
        return applySecurityHeaders(
          NextResponse.json({ error: "Cabeçalho Origin inválido." }, { status: 400 }),
          pathname
        );
      }
    }
  }

  const response = NextResponse.next();
  return applySecurityHeaders(response, pathname);
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico).*)"],
};
