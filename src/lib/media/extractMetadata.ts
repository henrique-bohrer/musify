"use client";

import { safeHexColor, sanitizeText } from "@/lib/security/sanitize";

export interface ExtractedMediaMetadata {
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationSeconds: number;
  coverBlob?: Blob;
  dominantColor: string;
  secondaryColor: string;
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 0) {
      return new TextDecoder("iso-8859-1").decode(bytes).replace(/\0+$/g, "");
    }
    if (encoding === 1) {
      return new TextDecoder("utf-16").decode(bytes).replace(/\0+$/g, "");
    }
    if (encoding === 2) {
      return new TextDecoder("utf-16be").decode(bytes).replace(/\0+$/g, "");
    }
    return new TextDecoder("utf-8").decode(bytes).replace(/\0+$/g, "");
  } catch {
    return "";
  }
}

/**
 * Lightweight zero-dependency ID3v2.3 / ID3v2.4 tag reader for MP3 files
 * (extracts TIT2 title, TPE1 artist, TALB album, TCON genre, and APIC cover art).
 */
interface Id3Tags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  coverBlob?: Blob;
}

async function readId3v2Tags(file: File): Promise<Id3Tags> {
  const headBuf = await file.slice(0, 10).arrayBuffer();
  const head = new Uint8Array(headBuf);
  if (head.length < 10 || head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) {
    return {};
  }

  const version = head[3] ?? 3;
  // Synchsafe 28-bit tag size
  const tagSize =
    (((head[6] ?? 0) & 0x7f) << 21) |
    (((head[7] ?? 0) & 0x7f) << 14) |
    (((head[8] ?? 0) & 0x7f) << 7) |
    ((head[9] ?? 0) & 0x7f);

  // Cap header read to 4 MB to prevent DoS from malformed huge ID3 tags
  const readLen = Math.min(tagSize + 10, 4 * 1024 * 1024, file.size);
  const fullBuf = await file.slice(0, readLen).arrayBuffer();
  const data = new Uint8Array(fullBuf);

  const out: {
    title?: string;
    artist?: string;
    album?: string;
    genre?: string;
    coverBlob?: Blob;
  } = {};

  let offset = 10;
  // Skip extended header if present
  const flags = head[5] ?? 0;
  if ((flags & 0x40) !== 0 && offset + 4 < data.length) {
    const extSize =
      ((data[offset] ?? 0) << 24) |
      ((data[offset + 1] ?? 0) << 16) |
      ((data[offset + 2] ?? 0) << 8) |
      (data[offset + 3] ?? 0);
    offset += Math.max(4, extSize);
  }

  while (offset + 10 < data.length) {
    const frameId = String.fromCharCode(
      data[offset] ?? 0,
      data[offset + 1] ?? 0,
      data[offset + 2] ?? 0,
      data[offset + 3] ?? 0
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      version >= 4
        ? (((data[offset + 4] ?? 0) & 0x7f) << 21) |
          (((data[offset + 5] ?? 0) & 0x7f) << 14) |
          (((data[offset + 6] ?? 0) & 0x7f) << 7) |
          ((data[offset + 7] ?? 0) & 0x7f)
        : (((data[offset + 4] ?? 0) << 24) >>> 0) +
          ((data[offset + 5] ?? 0) << 16) +
          ((data[offset + 6] ?? 0) << 8) +
          (data[offset + 7] ?? 0);

    offset += 10;
    if (frameSize <= 0 || offset + frameSize > data.length) break;

    const payload = data.subarray(offset, offset + frameSize);
    offset += frameSize;

    if (frameId === "TIT2" || frameId === "TPE1" || frameId === "TALB" || frameId === "TCON") {
      const encoding = payload[0] ?? 0;
      const value = sanitizeText(decodeId3Text(payload.subarray(1), encoding), 120);
      if (!value) continue;
      if (frameId === "TIT2") out.title = value;
      if (frameId === "TPE1") out.artist = value;
      if (frameId === "TALB") out.album = value;
      if (frameId === "TCON") out.genre = value.replace(/^\(\d+\)/, "").trim() || value;
    } else if (frameId === "APIC" && !out.coverBlob) {
      // APIC: [encoding(1)][mime\0][picType(1)][desc\0][imageData]
      const encoding = payload[0] ?? 0;
      let cursor = 1;
      const mimeStart = cursor;
      while (cursor < payload.length && payload[cursor] !== 0) cursor++;
      const mime = new TextDecoder("ascii")
        .decode(payload.subarray(mimeStart, cursor))
        .toLowerCase();
      cursor += 2; // skip null + picture type byte

      // Skip description (1 null byte for latin1/utf8, 2 null bytes for utf16)
      if (encoding === 1 || encoding === 2) {
        while (cursor + 1 < payload.length && !(payload[cursor] === 0 && payload[cursor + 1] === 0)) {
          cursor += 2;
        }
        cursor += 2;
      } else {
        while (cursor < payload.length && payload[cursor] !== 0) cursor++;
        cursor += 1;
      }

      if (
        cursor < payload.length &&
        (mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png" || mime === "image/webp")
      ) {
        const imgBytes = payload.slice(cursor);
        const MAX_EMBEDDED_COVER_BYTES = 6 * 1024 * 1024;
        if (imgBytes.length >= 12 && imgBytes.length <= MAX_EMBEDDED_COVER_BYTES) {
          const isPng =
            imgBytes[0] === 0x89 &&
            imgBytes[1] === 0x50 &&
            imgBytes[2] === 0x4e &&
            imgBytes[3] === 0x47;
          const isJpeg =
            imgBytes[0] === 0xff &&
            imgBytes[1] === 0xd8 &&
            imgBytes[2] === 0xff;
          const isWebp =
            imgBytes[0] === 0x52 &&
            imgBytes[1] === 0x49 &&
            imgBytes[2] === 0x46 &&
            imgBytes[3] === 0x46 &&
            imgBytes[8] === 0x57 &&
            imgBytes[9] === 0x45 &&
            imgBytes[10] === 0x42 &&
            imgBytes[11] === 0x50;

          if (isPng || isJpeg || isWebp) {
            const verifiedMime = isPng
              ? "image/png"
              : isJpeg
                ? "image/jpeg"
                : "image/webp";
            out.coverBlob = new Blob([imgBytes], { type: verifiedMime });
          }
        }
      }
    }
  }

  return out;
}

/**
 * Probes real duration of a local audio or video Blob via offscreen media element.
 */
export function probeMediaDuration(blob: Blob, isVideo: boolean): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const el = document.createElement(isVideo ? "video" : "audio");
    el.preload = "metadata";

    const cleanup = (seconds: number) => {
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      el.load();
      resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 180);
    };

    const timer = window.setTimeout(() => cleanup(180), 4000);
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      cleanup(el.duration);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      cleanup(180);
    };
    el.src = url;
  });
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

/**
 * Extracts vibrant dominant & secondary colors from an uploaded or embedded cover image
 * so Adaptive Ambient Glow reacts authentically to the user's own tracks.
 */
export async function extractPaletteFromImageBlob(
  blob: Blob
): Promise<{ dominantColor: string; secondaryColor: string }> {
  return new Promise((resolve) => {
    const fallback = { dominantColor: "#E8A85A", secondaryColor: "#5C7CFA" };
    const url = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const { data } = ctx.getImageData(0, 0, 24, 24);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        let bestSat = -1;
        let vibrant: [number, number, number] = [232, 168, 90];

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          // Ignore near-black and near-white pixels
          if (lum < 35 || lum > 235) continue;
          const sat = max === 0 ? 0 : (max - min) / max;
          if (sat > bestSat) {
            bestSat = sat;
            vibrant = [r, g, b];
          }
          rSum += r;
          gSum += g;
          bSum += b;
          count++;
        }

        URL.revokeObjectURL(url);
        if (count === 0) {
          resolve(fallback);
          return;
        }

        const primary = safeHexColor(rgbToHex(vibrant[0], vibrant[1], vibrant[2]));
        const secondary = safeHexColor(
          rgbToHex(rSum / count, gSum / count, bSum / count),
          "#5C7CFA"
        );
        resolve({ dominantColor: primary, secondaryColor: secondary });
      } catch {
        URL.revokeObjectURL(url);
        resolve(fallback);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(fallback);
    };

    img.src = url;
  });
}

function parseFilenameFallback(filename: string): { artist: string; title: string } {
  const withoutExt = filename.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const dashParts = withoutExt.split(/\s+-\s+/);
  if (dashParts.length >= 2) {
    return {
      artist: sanitizeText(dashParts[0] ?? "Artista Local", 80) || "Artista Local",
      title: sanitizeText(dashParts.slice(1).join(" - "), 120) || "Faixa Importada",
    };
  }
  return {
    artist: "Biblioteca Local",
    title: sanitizeText(withoutExt, 120) || "Faixa Importada",
  };
}

const DEFAULT_PALETTES = [
  { dominantColor: "#E8845A", secondaryColor: "#7C3AED" },
  { dominantColor: "#38BDF8", secondaryColor: "#6366F1" },
  { dominantColor: "#14B8A6", secondaryColor: "#0EA5E9" },
  { dominantColor: "#F59E0B", secondaryColor: "#EC4899" },
  { dominantColor: "#A855F7", secondaryColor: "#3B82F6" },
];

export async function extractLocalFileMetadata(
  file: File,
  isVideo: boolean
): Promise<ExtractedMediaMetadata> {
  const [id3, durationSeconds] = await Promise.all([
    readId3v2Tags(file).catch((): Id3Tags => ({})),
    probeMediaDuration(file, isVideo),
  ]);

  const fallbackNames = parseFilenameFallback(file.name);
  const title = id3.title || fallbackNames.title;
  const artist = id3.artist || fallbackNames.artist;
  const album = id3.album || "Importados do Dispositivo";
  const genre = id3.genre || (isVideo ? "Videoclipe Local" : "Importado");

  let palette =
    DEFAULT_PALETTES[
      Math.abs(title.charCodeAt(0) + artist.charCodeAt(0)) % DEFAULT_PALETTES.length
    ]!;

  if (id3.coverBlob) {
    palette = await extractPaletteFromImageBlob(id3.coverBlob);
  }

  return {
    title,
    artist,
    album,
    genre,
    durationSeconds,
    coverBlob: id3.coverBlob,
    dominantColor: palette.dominantColor,
    secondaryColor: palette.secondaryColor,
  };
}
