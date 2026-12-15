import crypto from "node:crypto";

/**
 * Server-only cryptographic key management for Musify.
 * - Strictly requires an independent MUSIFY_SESSION_SECRET (>= 32 chars) in production.
 * - NEVER falls back to SPOTIFY_CLIENT_SECRET.
 * - NEVER silently uses an ephemeral random key in production (fails closed).
 * - Derives domain-separated 256-bit subkeys via HKDF-SHA256.
 */

const MIN_SECRET_LENGTH = 32;
const HKDF_SALT = Buffer.from("musify-key-derivation-v1", "utf8");
const FORBIDDEN_PLACEHOLDERS = new Set([
  "changeme",
  "change-me",
  "secret",
  "musify_session_secret",
  "your-secret-here",
  "replace-me",
  "00000000000000000000000000000000",
]);

let ephemeralDevSecret: string | null = null;
let warnedAboutDevFallback = false;

export class SessionSecretConfigError extends Error {
  public readonly code = "SESSION_SECRET_MISCONFIGURED";

  constructor(message: string) {
    super(message);
    this.name = "SessionSecretConfigError";
  }
}

export function isSessionSecretConfigError(
  err: unknown
): err is SessionSecretConfigError {
  return (
    err instanceof SessionSecretConfigError ||
    (typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: unknown }).code === "SESSION_SECRET_MISCONFIGURED")
  );
}

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL === "1" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.VERCEL_ENV === "preview"
  );
}

function cleanSecret(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

function hasSufficientEntropy(secret: string): boolean {
  if (secret.length < MIN_SECRET_LENGTH) return false;
  if (FORBIDDEN_PLACEHOLDERS.has(secret.toLowerCase())) return false;
  // Reject trivial repeated characters (e.g. "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
  const uniqueChars = new Set(secret).size;
  return uniqueChars >= 10;
}

function resolveMasterSecret(): string {
  const configured = cleanSecret(process.env.MUSIFY_SESSION_SECRET);
  const spotifySecret = cleanSecret(process.env.SPOTIFY_CLIENT_SECRET);

  if (configured.length > 0) {
    if (!hasSufficientEntropy(configured)) {
      throw new SessionSecretConfigError(
        "MUSIFY_SESSION_SECRET inválida: use ao menos 32 caracteres com alta entropia."
      );
    }
    if (spotifySecret.length > 0 && configured === spotifySecret) {
      throw new SessionSecretConfigError(
        "MUSIFY_SESSION_SECRET deve ser independente e diferente de SPOTIFY_CLIENT_SECRET."
      );
    }
    return configured;
  }

  if (isProductionRuntime()) {
    throw new SessionSecretConfigError(
      "MUSIFY_SESSION_SECRET obrigatória não configurada no ambiente de produção."
    );
  }

  // Local development only (NODE_ENV !== "production" && !VERCEL)
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString("hex");
  }
  if (!warnedAboutDevFallback) {
    warnedAboutDevFallback = true;
    console.warn(
      "[Musify Security] MUSIFY_SESSION_SECRET ausente em desenvolvimento local; usando chave temporária apenas para dev."
    );
  }
  return ephemeralDevSecret;
}

function deriveSubkey(purposeInfo: string): Buffer {
  const master = resolveMasterSecret();
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(master, "utf8"),
      HKDF_SALT,
      Buffer.from(purposeInfo, "utf8"),
      32
    )
  );
}

export function getSessionSigningKey(): Buffer {
  return deriveSubkey("musify:session-hmac-sha256:v1");
}

export function getSpotifyCookieEncryptionKey(): Buffer {
  return deriveSubkey("musify:spotify-cookie-aes-256-gcm:v1");
}
