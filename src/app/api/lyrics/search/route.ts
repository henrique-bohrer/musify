import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildFallbackLyricsFromPlainText,
  parseLrcContent,
} from "@/lib/media/lrcParser";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { sanitizeText } from "@/lib/security/sanitize";

/**
 * Hardened server-side proxy for LRCLIB synchronized lyrics.
 * - Keeps browser CSP `connect-src 'self'` strict (no third-party origins exposed to client).
 * - Hardcoded upstream origin (`https://lrclib.net`) prevents SSRF.
 * - Validates & sanitizes both request query params and every returned lyric line against XSS.
 */

const lyricsQuerySchema = z.object({
  trackName: z
    .string()
    .trim()
    .min(1, "Informe o nome da música")
    .max(150, "Nome da música muito longo")
    .transform((v) => sanitizeText(v, 150))
    .refine((v) => v.length >= 1, "Nome da música inválido"),
  artistName: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default("")
    .transform((v) => sanitizeText(v, 120)),
  albumName: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default("")
    .transform((v) => sanitizeText(v, 120)),
  duration: z.coerce.number().finite().min(1).max(36000).optional(),
});

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const LRCLIB_ORIGIN = "https://lrclib.net";
const MAX_LRCLIB_RESPONSE_BYTES = 512 * 1024; // 512 KB cap

async function fetchLrcLibJson(endpointPath: string, params: URLSearchParams): Promise<unknown> {
  const url = `${LRCLIB_ORIGIN}${endpointPath}?${params.toString()}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "User-Agent": "Musify/1.0 (https://github.com/musify)",
    },
    redirect: "error",
    signal: AbortSignal.timeout(6000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const contentLength = res.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_LRCLIB_RESPONSE_BYTES) {
    return null;
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > MAX_LRCLIB_RESPONSE_BYTES) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`lyrics:${ip}`, { limit: 30, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de buscas de letras excedido. Aguarde um instante." },
      { status: 429, headers: rlHeaders }
    );
  }

  const url = new URL(request.url);
  const parsed = lyricsQuerySchema.safeParse({
    trackName: url.searchParams.get("trackName") ?? "",
    artistName: url.searchParams.get("artistName") ?? "",
    albumName: url.searchParams.get("albumName") ?? "",
    duration: url.searchParams.get("duration") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Parâmetros de busca de letra inválidos.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: rlHeaders }
    );
  }

  const { trackName, artistName, albumName, duration } = parsed.data;

  try {
    let best: LrcLibRecord | null = null;

    // 1. Try exact match when artist is known
    if (artistName) {
      const exactParams = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
      });
      if (albumName) exactParams.set("album_name", albumName);
      if (duration) exactParams.set("duration", String(Math.round(duration)));

      const exact = (await fetchLrcLibJson("/api/get", exactParams)) as LrcLibRecord | null;
      if (exact && (exact.syncedLyrics || exact.plainLyrics)) {
        best = exact;
      }
    }

    // 2. Fallback to fuzzy search prioritizing entries with syncedLyrics
    if (!best) {
      const searchParams = new URLSearchParams({
        q: artistName ? `${artistName} ${trackName}` : trackName,
      });
      const list = (await fetchLrcLibJson("/api/search", searchParams)) as
        | LrcLibRecord[]
        | null;
      if (Array.isArray(list) && list.length > 0) {
        best =
          list.find((item) => Boolean(item.syncedLyrics)) ??
          list.find((item) => Boolean(item.plainLyrics)) ??
          null;
      }
    }

    if (!best) {
      return NextResponse.json(
        { found: false, isSynced: false, lines: [] },
        { status: 200, headers: rlHeaders }
      );
    }

    if (best.syncedLyrics) {
      const syncedLines = parseLrcContent(best.syncedLyrics);
      if (syncedLines.length > 0) {
        return NextResponse.json(
          {
            found: true,
            isSynced: true,
            trackName: sanitizeText(best.trackName ?? trackName, 150),
            artistName: sanitizeText(best.artistName ?? artistName, 120),
            attribution: "LRCLIB (Sincronizada)",
            lines: syncedLines,
          },
          { status: 200, headers: rlHeaders }
        );
      }
    }

    if (best.plainLyrics) {
      const fallbackLines = buildFallbackLyricsFromPlainText(
        best.plainLyrics,
        best.duration ?? duration ?? 180
      );
      if (fallbackLines.length > 0) {
        return NextResponse.json(
          {
            found: true,
            isSynced: false,
            trackName: sanitizeText(best.trackName ?? trackName, 150),
            artistName: sanitizeText(best.artistName ?? artistName, 120),
            attribution: "LRCLIB (Texto)",
            lines: fallbackLines,
          },
          { status: 200, headers: rlHeaders }
        );
      }
    }

    return NextResponse.json(
      { found: false, isSynced: false, lines: [] },
      { status: 200, headers: rlHeaders }
    );
  } catch {
    return NextResponse.json(
      { error: "Serviço externo de letras indisponível no momento." },
      { status: 502, headers: rlHeaders }
    );
  }
}
