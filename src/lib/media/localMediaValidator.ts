/**
 * Client-side binary magic-byte validation for local media imports.
 * Rejects disguised executables, HTML/SVG files, and oversized uploads.
 */

export const MAX_AUDIO_VIDEO_BYTES = 120 * 1024 * 1024; // 120 MB
export const MAX_COVER_BYTES = 6 * 1024 * 1024; // 6 MB
export const MAX_LRC_BYTES = 200 * 1024; // 200 KB

export type LocalFileValidationResult =
  | { ok: true; kind: "audio" | "video" | "image" | "lrc"; detectedMime: string }
  | { ok: false; error: string };

async function readHeaderBytes(file: File, length = 16): Promise<Uint8Array> {
  const slice = file.slice(0, length);
  const buf = await slice.arrayBuffer();
  return new Uint8Array(buf);
}

function asciiAt(bytes: Uint8Array, offset: number, len: number): string {
  let out = "";
  for (let i = 0; i < len && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

export async function validateAudioOrVideoFile(
  file: File
): Promise<LocalFileValidationResult> {
  if (file.size <= 0) {
    return { ok: false, error: "Arquivo vazio." };
  }
  if (file.size > MAX_AUDIO_VIDEO_BYTES) {
    return { ok: false, error: "Arquivo excede o limite máximo de 120 MB." };
  }

  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const bytes = await readHeaderBytes(file, 16);
  const b0 = bytes[0] ?? 0;
  const b1 = bytes[1] ?? 0;
  const b2 = bytes[2] ?? 0;
  const b3 = bytes[3] ?? 0;

  // MP3: "ID3" or MPEG frame sync (0xFF 0xE0..0xFF)
  const isMp3 =
    (b0 === 0x49 && b1 === 0x44 && b2 === 0x33) ||
    (b0 === 0xff && (b1 & 0xe0) === 0xe0);
  if (isMp3 && (ext === "mp3" || file.type === "audio/mpeg" || ext === "aac")) {
    return { ok: true, kind: "audio", detectedMime: "audio/mpeg" };
  }

  // WAV: RIFF....WAVE
  if (asciiAt(bytes, 0, 4) === "RIFF" && asciiAt(bytes, 8, 4) === "WAVE") {
    return { ok: true, kind: "audio", detectedMime: "audio/wav" };
  }

  // OGG: OggS
  if (asciiAt(bytes, 0, 4) === "OggS") {
    return { ok: true, kind: "audio", detectedMime: "audio/ogg" };
  }

  // FLAC: fLaC
  if (asciiAt(bytes, 0, 4) === "fLaC") {
    return { ok: true, kind: "audio", detectedMime: "audio/flac" };
  }

  // ISO BMFF (MP4 / M4A / M4V): ....ftyp
  if (asciiAt(bytes, 4, 4) === "ftyp") {
    if (ext === "m4a" || file.type === "audio/mp4" || file.type === "audio/x-m4a") {
      return { ok: true, kind: "audio", detectedMime: "audio/mp4" };
    }
    return { ok: true, kind: "video", detectedMime: "video/mp4" };
  }

  // WebM / Matroska: 1A 45 DF A3
  if (b0 === 0x1a && b1 === 0x45 && b2 === 0xdf && b3 === 0xa3) {
    if (ext === "weba" || file.type === "audio/webm") {
      return { ok: true, kind: "audio", detectedMime: "audio/webm" };
    }
    return { ok: true, kind: "video", detectedMime: "video/webm" };
  }

  return {
    ok: false,
    error:
      "Formato não suportado ou assinatura binária inválida. Use MP3, WAV, OGG, FLAC, M4A, MP4 ou WebM.",
  };
}

export async function validateCoverImageFile(
  file: File
): Promise<LocalFileValidationResult> {
  if (file.size <= 0 || file.size > MAX_COVER_BYTES) {
    return { ok: false, error: "Imagem deve ter entre 1 byte e 6 MB." };
  }

  // Explicitly block SVG user uploads to prevent stored SVG script execution
  const bytes = await readHeaderBytes(file, 12);
  const b0 = bytes[0] ?? 0;
  const b1 = bytes[1] ?? 0;
  const b2 = bytes[2] ?? 0;
  const b3 = bytes[3] ?? 0;

  // PNG: 89 50 4E 47
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) {
    return { ok: true, kind: "image", detectedMime: "image/png" };
  }
  // JPEG: FF D8 FF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
    return { ok: true, kind: "image", detectedMime: "image/jpeg" };
  }
  // WebP: RIFF....WEBP
  if (asciiAt(bytes, 0, 4) === "RIFF" && asciiAt(bytes, 8, 4) === "WEBP") {
    return { ok: true, kind: "image", detectedMime: "image/webp" };
  }

  return {
    ok: false,
    error: "Capa inválida. Envie apenas PNG, JPEG ou WebP.",
  };
}

export function validateLrcFile(file: File): LocalFileValidationResult {
  if (file.size <= 0 || file.size > MAX_LRC_BYTES) {
    return { ok: false, error: "Arquivo .lrc deve ter no máximo 200 KB." };
  }
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext !== "lrc" && ext !== "txt") {
    return { ok: false, error: "Envie um arquivo de letra .lrc ou .txt." };
  }
  return { ok: true, kind: "lrc", detectedMime: "text/plain" };
}
