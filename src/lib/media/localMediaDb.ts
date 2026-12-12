"use client";

import { isSafeMediaUrl, safeHexColor, sanitizeText } from "@/lib/security/sanitize";
import type {
  CollectionType,
  CreatorRole,
  EnrichedMediaItem,
  MediaType,
  SynchronizedLyrics,
} from "@/types/media";

/**
 * Persistent browser storage (IndexedDB) for user-imported local audio/video tracks,
 * cover art, and synchronized lyrics, with an explicit allowlist of app-created Blob URLs.
 */

const DB_NAME = "musify_local_media_v1";
const DB_VERSION = 1;
const STORE_NAME = "tracks";

// Explicit registry of Blob URLs minted ONLY by Musify from validated local Blobs
const registeredLocalBlobUrls = new Set<string>();
const urlsByTrackId = new Map<string, string[]>();

export function registerLocalBlobUrl(trackId: string, blob: Blob): string {
  const url = URL.createObjectURL(blob);
  registeredLocalBlobUrls.add(url);
  const list = urlsByTrackId.get(trackId) ?? [];
  list.push(url);
  urlsByTrackId.set(trackId, list);
  return url;
}

export function revokeTrackBlobUrls(trackId: string): void {
  const list = urlsByTrackId.get(trackId);
  if (!list) return;
  for (const url of list) {
    registeredLocalBlobUrls.delete(url);
    URL.revokeObjectURL(url);
  }
  urlsByTrackId.delete(trackId);
}

export function isRegisteredLocalBlobUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== "string") return false;
  if (typeof window === "undefined") return false;
  return (
    url.startsWith(`blob:${window.location.origin}/`) &&
    registeredLocalBlobUrls.has(url)
  );
}

/**
 * Client-side playback guard: permits verified safe URLs (local `/` or public `https://`)
 * OR app-minted validated local Blob URLs registered from IndexedDB.
 */
export function isPlayableClientMediaUrl(url: string | null | undefined): boolean {
  return isSafeMediaUrl(url) || isRegisteredLocalBlobUrl(url);
}

export function resolvePlayableClientUrl(
  url: string | null | undefined,
  fallback = "/media/covers/default.svg"
): string {
  if (isPlayableClientMediaUrl(url)) return url!.trim();
  return fallback;
}

export interface StoredLocalTrackRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  type: MediaType;
  durationSeconds: number;
  dominantColor: string;
  secondaryColor: string;
  audioBlob: Blob;
  videoBlob?: Blob;
  coverBlob?: Blob;
  lyrics?: SynchronizedLyrics;
  sizeBytes: number;
  createdAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB indisponível neste navegador."));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Falha ao abrir IndexedDB."));
  });
}

function inferCollectionType(type: MediaType): CollectionType {
  if (type === "podcast_episode") return "podcast_show";
  if (type === "audiobook_chapter") return "audiobook";
  return "album";
}

function inferCreatorRole(type: MediaType): CreatorRole {
  if (type === "podcast_episode") return "podcaster";
  if (type === "audiobook_chapter") return "author";
  return "artist";
}

export function hydrateLocalRecordToMediaItem(
  record: StoredLocalTrackRecord
): EnrichedMediaItem {
  revokeTrackBlobUrls(record.id);

  const audioUrl = registerLocalBlobUrl(record.id, record.audioBlob);
  const videoUrl = record.videoBlob
    ? registerLocalBlobUrl(record.id, record.videoBlob)
    : undefined;
  const resolvedCoverUrl = record.coverBlob
    ? registerLocalBlobUrl(record.id, record.coverBlob)
    : "/media/covers/default.svg";

  const safeTitle = sanitizeText(record.title, 120) || "Faixa Local";
  const safeArtist = sanitizeText(record.artist, 80) || "Biblioteca Local";
  const safeAlbum = sanitizeText(record.album, 100) || "Importados do Dispositivo";
  const safeGenre = sanitizeText(record.genre, 50) || "Importado";
  const dominantColor = safeHexColor(record.dominantColor);
  const secondaryColor = safeHexColor(record.secondaryColor, "#5C7CFA");

  const creatorId = `local-cr-${record.id}`;
  const collectionId = `local-col-${record.id}`;

  return {
    id: record.id,
    collectionId,
    creatorId,
    title: safeTitle,
    type: record.type,
    genre: safeGenre,
    trackNumber: 1,
    durationSeconds: Math.max(1, Math.round(record.durationSeconds)),
    audioUrl,
    videoUrl,
    coverUrl: resolvedCoverUrl,
    description: `Arquivo importado localmente (${(record.sizeBytes / (1024 * 1024)).toFixed(1)} MB) · Armazenado no seu dispositivo.`,
    playCount: 0,
    creator: {
      id: creatorId,
      name: safeArtist,
      slug: creatorId,
      role: inferCreatorRole(record.type),
      bio: "Mídia importada localmente no dispositivo.",
      imageUrl: resolvedCoverUrl,
      verified: false,
    },
    collection: {
      id: collectionId,
      creatorId,
      title: safeAlbum,
      slug: collectionId,
      type: inferCollectionType(record.type),
      genre: safeGenre,
      description: "Coleção local armazenada no navegador.",
      coverUrl: resolvedCoverUrl,
      dominantColor,
      secondaryColor,
      releaseDate: record.createdAt.slice(0, 10),
      language: "pt-BR",
      isExplicit: false,
    },
    resolvedCoverUrl,
    dominantColor,
    secondaryColor,
    lyrics: record.lyrics,
    chapters: [],
  };
}

export async function saveLocalTrackRecord(
  record: StoredLocalTrackRecord
): Promise<EnrichedMediaItem> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Falha ao salvar faixa local."));
  });
  db.close();
  return hydrateLocalRecordToMediaItem(record);
}

export async function loadAllLocalTracks(): Promise<{
  items: EnrichedMediaItem[];
  totalBytes: number;
}> {
  const db = await openDb();
  const records = await new Promise<StoredLocalTrackRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as StoredLocalTrackRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error("Falha ao ler faixas locais."));
  });
  db.close();

  records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let totalBytes = 0;
  const items = records.map((rec) => {
    totalBytes += rec.sizeBytes || 0;
    return hydrateLocalRecordToMediaItem(rec);
  });

  return { items, totalBytes };
}

export async function updateLocalTrackLyrics(
  trackId: string,
  lyrics: SynchronizedLyrics
): Promise<EnrichedMediaItem | null> {
  const db = await openDb();
  const existing = await new Promise<StoredLocalTrackRecord | undefined>(
    (resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => resolve(req.result as StoredLocalTrackRecord | undefined);
      req.onerror = () => reject(req.error);
    }
  );
  if (!existing) {
    db.close();
    return null;
  }

  const updated: StoredLocalTrackRecord = { ...existing, lyrics };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return hydrateLocalRecordToMediaItem(updated);
}

export async function deleteLocalTrackRecord(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  revokeTrackBlobUrls(trackId);
}
