import { sanitizeText } from "@/lib/security/sanitize";
import type { LyricLine, SynchronizedLyrics } from "@/types/media";

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Parses standard LRC text (including multi-timestamp lines) into sorted LyricLine[].
 * Sanitizes every line against XSS and ignores empty metadata/comment tags.
 */
export function parseLrcContent(rawLrc: string): LyricLine[] {
  if (!rawLrc || typeof rawLrc !== "string") return [];
  const bounded = rawLrc.slice(0, 200_000);
  const lines: LyricLine[] = [];

  for (const rawLine of bounded.split(/\r?\n/)) {
    const timestamps: number[] = [];
    LRC_TIMESTAMP_REGEX.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = LRC_TIMESTAMP_REGEX.exec(rawLine)) !== null) {
      const minutes = Number(match[1] ?? 0);
      const seconds = Number(match[2] ?? 0);
      const fracRaw = match[3] ?? "0";
      // Normalize centiseconds (.45 -> 450ms) and milliseconds (.450 -> 450ms)
      const ms =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : Number(fracRaw.slice(0, 3));

      if (Number.isFinite(minutes) && Number.isFinite(seconds) && Number.isFinite(ms)) {
        timestamps.push(minutes * 60_000 + seconds * 1000 + ms);
      }
    }

    if (timestamps.length === 0) continue;

    const textOnly = sanitizeText(rawLine.replace(LRC_TIMESTAMP_REGEX, ""), 280);
    if (!textOnly) continue;

    for (const timeMs of timestamps) {
      lines.push({ timeMs, text: textOnly });
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Converts plain (unsynced) lyrics into evenly spaced lines as a graceful fallback.
 */
export function buildFallbackLyricsFromPlainText(
  plainText: string,
  durationSeconds: number
): LyricLine[] {
  const cleanedLines = plainText
    .slice(0, 100_000)
    .split(/\r?\n/)
    .map((line) => sanitizeText(line, 280))
    .filter((line) => line.length > 0);

  if (cleanedLines.length === 0) return [];
  const totalMs = Math.max(durationSeconds, 30) * 1000;
  const stepMs = Math.floor(totalMs / cleanedLines.length);

  return cleanedLines.map((text, idx) => ({
    timeMs: idx * stepMs,
    text,
  }));
}

export function buildSynchronizedLyricsObject(
  mediaItemId: string,
  lines: LyricLine[],
  isSynced: boolean,
  sourceAttribution: string
): SynchronizedLyrics {
  return {
    id: `lyr-${mediaItemId}`,
    mediaItemId,
    language: "auto",
    isSynced,
    lines,
    sourceAttribution: sanitizeText(sourceAttribution, 80),
  };
}
