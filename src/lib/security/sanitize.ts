/**
 * Centralized sanitization and URL/CSS safety utilities (Security by Design).
 * - Blocks XSS vectors, dangerous URI schemes, CSS injection, path traversal, and SSRF targets.
 */

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F]/g;
const HTML_TAG_REGEX = /<[^>]*>/g;
const DANGEROUS_PROTOCOL_REGEX = /^\s*(javascript|data|vbscript|file|blob):/i;

/**
 * Checks whether a hostname resolves to a private, loopback, or metadata IP (anti-SSRF).
 */
function isPrivateOrLocalHostname(hostname: string): boolean {
  // Normalize case, strip IPv6 brackets, and strip trailing DNS root dots (prevents `localhost.` SSRF bypass)
  const lower = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");

  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal" ||
    lower === "metadata" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "::" ||
    /^(0+:){7}0*1$/.test(lower) ||
    /^(0+:){7}0+$/.test(lower)
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT / benchmark / multicast / reserved ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (AWS/GCP metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
    if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  }

  // IPv6 private / link-local / multicast / NAT64 / IPv4-mapped
  if (
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("ff") ||
    lower.startsWith("64:ff9b:") ||
    /^fe[89ab][0-9a-f]/i.test(lower) ||
    lower.includes("::ffff:") ||
    lower.startsWith("0:0:0:0:0:ffff:")
  ) {
    return true;
  }

  return false;
}

/**
 * Validates that a media or image URL uses ONLY:
 *  - Safe local relative paths starting with `/` (no `//`, no `\`, no `..`, no control chars)
 *  - Strict `https://` public URLs (blocking private/loopback/metadata IPs for SSRF defense)
 */
export function isSafeMediaUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return false;
  if (CONTROL_CHARS_REGEX.test(trimmed)) return false;
  if (DANGEROUS_PROTOCOL_REGEX.test(trimmed)) return false;

  // Allow safe relative local paths (e.g., /media/audio/track.mp3)
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return false;
    if (trimmed.includes("\\") || trimmed.includes("..")) return false;
    return /^\/[A-Za-z0-9\-._~/%]+$/.test(trimmed);
  }

  // Otherwise require strict HTTPS with non-private host
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns a verified safe media URL or a safe fallback path.
 */
export function resolveSafeMediaUrl(
  rawUrl: string | null | undefined,
  fallback = "/media/covers/default.svg"
): string {
  return isSafeMediaUrl(rawUrl) ? rawUrl!.trim() : fallback;
}

/**
 * Sanitizes user-supplied text (playlist titles, bookmark notes, lyrics, metadata)
 * by removing control characters, stripping raw HTML tags, and bounding length.
 */
export function sanitizeText(input: string, maxLength = 500): string {
  if (typeof input !== "string") return "";
  let cleaned = input.normalize("NFKC").replace(CONTROL_CHARS_REGEX, "");

  // Iteratively strip complete HTML tags (handles nested tags like <<script>...)
  let previous = "";
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = cleaned.replace(HTML_TAG_REGEX, "");
  }

  // Strip any residual unclosed angle brackets, dangerous schemes, and inline event handlers
  return cleaned
    .replace(/[<>]/g, "")
    .replace(/\b(javascript|vbscript|data)\s*:/gi, "")
    .replace(/\bon[a-z]+\s*=/gi, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Sanitizes a search query string: strips control chars, HTML, and SQL wildcard tokens.
 */
export function sanitizeSearchQuery(input: string): string {
  return sanitizeText(input, 100)
    .replace(/[%_\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Validates strict 6-digit hex color to prevent CSS custom property injection.
 */
export function isValidHexColor(color: string | null | undefined): boolean {
  return typeof color === "string" && HEX_COLOR_REGEX.test(color.trim());
}

export function safeHexColor(
  color: string | null | undefined,
  fallback = "#E8A85A"
): string {
  return isValidHexColor(color) ? color!.trim() : fallback;
}

/**
 * Formats seconds into mm:ss or hh:mm:ss safely (handles NaN / Infinity / negatives).
 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
