import { NextResponse } from "next/server";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_TOKENS_COOKIE,
  clearSpotifyCookie,
  decryptJsonCookie,
  getSpotifyConfig,
  parseCookieValue,
  setEncryptedCookie,
  timingSafeStateEqual,
  type SpotifyOAuthPending,
  type SpotifyTokenBundle,
} from "@/lib/spotify/spotifyAuth";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const oauthError = url.searchParams.get("error");
  const { configured, clientId, clientSecret, redirectUri } = getSpotifyConfig(request.url);

  let appOrigin = url.origin;
  try {
    appOrigin = new URL(redirectUri).origin;
  } catch {
    // Keep request origin
  }

  const redirectWithError = (reason: string) => {
    const res = NextResponse.redirect(
      `${appOrigin}/spotify?error=${encodeURIComponent(reason)}`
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

  const rawPending = parseCookieValue(
    request.headers.get("cookie"),
    SPOTIFY_OAUTH_COOKIE
  );
  const pending = decryptJsonCookie<SpotifyOAuthPending>(rawPending);

  // Strict OAuth CSRF verification (state + 10-minute expiration)
  if (
    !pending ||
    !state ||
    !code ||
    !timingSafeStateEqual(state, pending.state) ||
    Date.now() - pending.createdAt > 10 * 60_000
  ) {
    return redirectWithError("invalid_state");
  }

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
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
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!tokenRes.ok) {
      return redirectWithError(`token_exchange_failed_${tokenRes.status}`);
    }

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!tokenData.access_token) {
      return redirectWithError("token_missing");
    }

    const bundle: SpotifyTokenBundle = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? "",
      expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    };

    const response = NextResponse.redirect(`${appOrigin}/spotify?connected=1`);
    clearSpotifyCookie(response, SPOTIFY_OAUTH_COOKIE);
    setEncryptedCookie(response, SPOTIFY_TOKENS_COOKIE, bundle, 60 * 60 * 24 * 30);
    return response;
  } catch {
    return redirectWithError("network_error");
  }
}
