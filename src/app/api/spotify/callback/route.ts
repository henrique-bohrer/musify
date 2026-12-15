import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
  consumeOAuthStateOnce,
  decryptJsonCookie,
  getSpotifyConfig,
  getTrustedAppOrigin,
  parseCookieValue,
  readBoundedJson,
  setEncryptedCookie,
  timingSafeStateEqual,
  type SpotifyOAuthPending,
  type SpotifyTokenBundle,
} from "@/lib/spotify/spotifyAuth";

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
};

const OAUTH_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`sp-callback:${ip}`, {
    limit: 20,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_NO_STORE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de autenticação. Aguarde um minuto." },
      { status: 429, headers: rlHeaders }
    );
  }

  const url = new URL(request.url);
  const code = (url.searchParams.get("code") ?? "").trim();
  const state = (url.searchParams.get("state") ?? "").trim();
  const oauthError = url.searchParams.get("error");
  const { configured, clientId, clientSecret, redirectUri } = getSpotifyConfig(
    request.url
  );
  const appOrigin = getTrustedAppOrigin(redirectUri, request.url);

  const redirectWithError = (reason: string) => {
    const res = NextResponse.redirect(
      `${appOrigin}/spotify?error=${encodeURIComponent(reason)}`,
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
    clearSpotifyCookie(res, SPOTIFY_OAUTH_COOKIE);
    return res;
  };

  if (oauthError) {
    return redirectWithError("access_denied");
  }

  if (!configured) {
    return redirectWithError("not_configured");
  }

  let pending: SpotifyOAuthPending | null = null;
  try {
    const rawPending = parseCookieValue(
      request.headers.get("cookie"),
      SPOTIFY_OAUTH_COOKIE
    );
    pending = decryptJsonCookie<SpotifyOAuthPending>(
      rawPending,
      SPOTIFY_OAUTH_COOKIE
    );
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return redirectWithError("service_unavailable");
    }
    return redirectWithError("invalid_state");
  }

  const now = Date.now();
  const hasValidPendingShape =
    Boolean(pending) &&
    typeof pending?.state === "string" &&
    pending.state.length >= 24 &&
    typeof pending?.codeVerifier === "string" &&
    pending.codeVerifier.length >= 43 &&
    pending.codeVerifier.length <= 128 &&
    typeof pending?.createdAt === "number" &&
    Number.isFinite(pending.createdAt) &&
    pending.createdAt <= now + 60_000 &&
    now - pending.createdAt <= OAUTH_TTL_MS;

  // Strict OAuth CSRF, PKCE, expiration, and single-use state verification
  if (
    !hasValidPendingShape ||
    !pending ||
    !state ||
    !code ||
    code.length > 2048 ||
    !timingSafeStateEqual(state, pending.state) ||
    !consumeOAuthStateOnce(pending.state)
  ) {
    return redirectWithError("invalid_state");
  }

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString(
      "base64"
    );
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: pending.codeVerifier,
    });

    const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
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

    if (!tokenRes.ok) {
      return redirectWithError("token_exchange_failed");
    }

    const tokenData = await readBoundedJson<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    }>(tokenRes, 65_536);

    if (!tokenData?.access_token) {
      return redirectWithError("token_missing");
    }

    const expiresInSec =
      typeof tokenData.expires_in === "number" &&
      Number.isFinite(tokenData.expires_in) &&
      tokenData.expires_in > 0 &&
      tokenData.expires_in <= 86400
        ? tokenData.expires_in
        : 3600;

    const bundle: SpotifyTokenBundle = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? "",
      expiresAt: Date.now() + expiresInSec * 1000,
    };

    const response = NextResponse.redirect(`${appOrigin}/spotify?connected=1`, {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
    clearSpotifyCookie(response, SPOTIFY_OAUTH_COOKIE);
    setEncryptedCookie(
      response,
      SPOTIFY_TOKENS_COOKIE,
      bundle,
      60 * 60 * 24 * 30
    );
    return response;
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return redirectWithError("service_unavailable");
    }
    return redirectWithError("network_error");
  }
}
