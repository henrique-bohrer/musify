import { sanitizeText } from "@/lib/security/sanitize";
import type { LyricLine, LyricWord, SynchronizedLyrics } from "@/types/media";

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_WORD_TIMESTAMP_REGEX = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

function toMilliseconds(minutesStr: string, secondsStr: string, fracRaw: string): number | null {
  const minutes = Number(minutesStr);
  const seconds = Number(secondsStr);
  const ms =
    fracRaw.length === 1
      ? Number(fracRaw) * 100
      : fracRaw.length === 2
        ? Number(fracRaw) * 10
        : Number(fracRaw.slice(0, 3));

  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || !Number.isFinite(ms)) {
    return null;
  }
  return minutes * 60_000 + seconds * 1000 + ms;
}

/**
 * Parses Enhanced LRC word-level timestamps (`<mm:ss.xx>word`) if present in a line.
 * Every word segment is strictly sanitized against XSS.
 */
function parseEnhancedWords(
  rawBody: string,
  lineStartMs: number
): { cleanText: string; words?: LyricWord[] } {
  ENHANCED_WORD_TIMESTAMP_REGEX.lastIndex = 0;
  const matches: { index: number; length: number; timeMs: number }[] = [];
  let match: RegExpExecArray | null;

  while ((match = ENHANCED_WORD_TIMESTAMP_REGEX.exec(rawBody)) !== null) {
    const timeMs = toMilliseconds(match[1] ?? "0", match[2] ?? "0", match[3] ?? "0");
    if (timeMs !== null) {
      matches.push({ index: match.index, length: match[0].length, timeMs });
    }
  }

  if (matches.length === 0) {
    return { cleanText: sanitizeText(rawBody, 280) };
  }

  const rawWords: { text: string; startMs: number }[] = [];

  // Optional leading text before the first <mm:ss.xx> tag
  const leading = sanitizeText(rawBody.slice(0, matches[0]!.index), 140);
  if (leading) {
    rawWords.push({ text: leading, startMs: lineStartMs });
  }

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i]!;
    const next = matches[i + 1];
    const sliceStart = current.index + current.length;
    const sliceEnd = next ? next.index : rawBody.length;
    const seg = sanitizeText(rawBody.slice(sliceStart, sliceEnd), 140);
    if (seg) {
      rawWords.push({ text: seg, startMs: current.timeMs });
    }
  }

  if (rawWords.length === 0) {
    return { cleanText: "" };
  }

  const words: LyricWord[] = rawWords.map((w, i) => {
    const nextStart = rawWords[i + 1]?.startMs;
    const estimatedEnd =
      nextStart !== undefined && nextStart > w.startMs
        ? nextStart
        : w.startMs + Math.max(260, w.text.length * 65);
    return {
      text: w.text,
      startMs: w.startMs,
      endMs: estimatedEnd,
    };
  });

  const cleanText = sanitizeText(words.map((w) => w.text).join(" "), 280);
  return { cleanText, words };
}

/**
 * Parses standard and Enhanced LRC text (including multi-timestamp lines) into sorted LyricLine[].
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
      const timeMs = toMilliseconds(match[1] ?? "0", match[2] ?? "0", match[3] ?? "0");
      if (timeMs !== null) {
        timestamps.push(timeMs);
      }
    }

    if (timestamps.length === 0) continue;

    const bodyWithoutLineTags = rawLine.replace(LRC_TIMESTAMP_REGEX, "");

    for (const timeMs of timestamps) {
      const { cleanText, words } = parseEnhancedWords(bodyWithoutLineTags, timeMs);
      if (!cleanText) continue;
      lines.push(words ? { timeMs, text: cleanText, words } : { timeMs, text: cleanText });
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Computes natural syllable/character-weighted word timings for Karaoke sweep when a line
 * does not already carry Enhanced LRC word-level timestamps.
 */
export function computeKaraokeWords(
  line: LyricLine,
  nextLineTimeMs: number | undefined,
  trackDurationMs: number
): { words: LyricWord[]; lineEndMs: number } {
  if (line.words && line.words.length > 0) {
    const lastWordEnd = line.words[line.words.length - 1]!.endMs;
    const lineEndMs = line.endTimeMs ?? lastWordEnd;
    return { words: line.words, lineEndMs };
  }

  const tokens = line.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { words: [], lineEndMs: line.timeMs + 2500 };
  }

  const rawGap =
    nextLineTimeMs !== undefined
      ? Math.max(600, nextLineTimeMs - line.timeMs)
      : Math.max(1800, Math.min(5500, trackDurationMs - line.timeMs));

  // Leave a subtle natural breath before the next verse, and cap overly long instrumental gaps
  // so the words finish singing before the instrumental interlude dots appear.
  const naturalReadingMs = Math.max(1400, line.text.length * 105 + tokens.length * 110);
  const maxSingWindow = Math.min(rawGap * 0.92, Math.max(naturalReadingMs * 1.15, 2400));
  const singDurationMs =
    line.endTimeMs && line.endTimeMs > line.timeMs
      ? line.endTimeMs - line.timeMs
      : Math.min(rawGap - Math.min(260, rawGap * 0.1), maxSingWindow);

  // Weight each word by vowel clusters + length + trailing punctuation pause
  const weights = tokens.map((word) => {
    const stripped = word.replace(/[^\p{L}\p{N}]/gu, "");
    const base = Math.max(1.6, stripped.length * 0.85 + 1.1);
    const pauseBonus = /[,;:—–]$/.test(word) ? 1.4 : /[.!?…]$/.test(word) ? 1.9 : 0;
    return base + pauseBonus;
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  let cursor = line.timeMs;

  const words: LyricWord[] = tokens.map((text, idx) => {
    const sliceMs = (weights[idx]! / totalWeight) * singDurationMs;
    const startMs = cursor;
    const endMs = cursor + sliceMs;
    cursor = endMs;
    return { text, startMs, endMs };
  });

  return { words, lineEndMs: cursor };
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
