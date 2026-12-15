import crypto from "node:crypto";
import {
  INITIAL_BOOKMARKS,
  INITIAL_PLAYBACK_PROGRESS,
  INITIAL_PLAYLISTS,
  getMediaById,
} from "@/data/catalog";
import type { Playlist, UserBookmark, UserPlaybackProgress } from "@/types/media";

/**
 * Server-side user-isolated data store enforcing strict ownership (Anti-IDOR / BOLA).
 * Mirrors the Row Level Security (RLS) policies defined in db/schema.sql.
 */

export interface StoredBookmark extends UserBookmark {
  userId: string;
}

const MAX_USERS_IN_MEMORY = 2000;
const MAX_PROGRESS_PER_USER = 500;
const MAX_BOOKMARKS_PER_USER = 200;
const MAX_TOTAL_BOOKMARKS = 10_000;
const MAX_PLAYLISTS_PER_USER = 100;
const MAX_TOTAL_PLAYLISTS = 5_000;

const progressByUser = new Map<string, Map<string, UserPlaybackProgress>>();
const bookmarksById = new Map<string, StoredBookmark>();
const playlistsById = new Map<string, Playlist>();

// Seed demo data owned exclusively by "user-demo" (and public playlists readable by all)
function seedIfNeeded(): void {
  if (playlistsById.size > 0) return;

  const demoProgress = new Map<string, UserPlaybackProgress>();
  for (const [mediaId, entry] of Object.entries(INITIAL_PLAYBACK_PROGRESS)) {
    demoProgress.set(mediaId, { ...entry });
  }
  progressByUser.set("user-demo", demoProgress);

  for (const bm of INITIAL_BOOKMARKS) {
    bookmarksById.set(bm.id, { ...bm, userId: "user-demo" });
  }

  for (const pl of INITIAL_PLAYLISTS) {
    playlistsById.set(pl.id, { ...pl });
  }
}

seedIfNeeded();

// === PROGRESS (Strictly scoped to session.userId) ===
export function listUserProgress(userId: string): UserPlaybackProgress[] {
  const userMap = progressByUser.get(userId);
  if (!userMap) return [];
  return Array.from(userMap.values()).sort((a, b) =>
    b.lastPlayedAt.localeCompare(a.lastPlayedAt)
  );
}

export function upsertUserProgress(
  userId: string,
  input: {
    mediaItemId: string;
    collectionId: string;
    positionSeconds: number;
    playbackRate: number;
    isCompleted: boolean;
  }
): UserPlaybackProgress | null {
  const item = getMediaById(input.mediaItemId);
  if (!item) return null;

  let userMap = progressByUser.get(userId);
  if (!userMap) {
    if (progressByUser.size >= MAX_USERS_IN_MEMORY) {
      const oldestUser = progressByUser.keys().next().value;
      if (oldestUser && oldestUser !== "user-demo") {
        progressByUser.delete(oldestUser);
      }
    }
    userMap = new Map();
    progressByUser.set(userId, userMap);
  }
  if (!userMap.has(item.id) && userMap.size >= MAX_PROGRESS_PER_USER) {
    const oldestMedia = userMap.keys().next().value;
    if (oldestMedia) userMap.delete(oldestMedia);
  }

  const record: UserPlaybackProgress = {
    mediaItemId: item.id,
    collectionId: item.collectionId,
    positionSeconds: Math.min(Math.floor(input.positionSeconds), item.durationSeconds),
    playbackRate: input.playbackRate,
    isCompleted: input.isCompleted,
    lastPlayedAt: new Date().toISOString(),
  };

  userMap.set(item.id, record);
  return record;
}

// === BOOKMARKS (Strict owner-only read/create/delete — Anti-IDOR) ===
export function listUserBookmarks(userId: string): UserBookmark[] {
  const result: UserBookmark[] = [];
  for (const bm of bookmarksById.values()) {
    if (bm.userId === userId) {
      result.push({
        id: bm.id,
        mediaItemId: bm.mediaItemId,
        timestampSeconds: bm.timestampSeconds,
        note: bm.note,
        createdAt: bm.createdAt,
      });
    }
  }
  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createUserBookmark(
  userId: string,
  input: { mediaItemId: string; timestampSeconds: number; note: string }
): UserBookmark | null {
  const item = getMediaById(input.mediaItemId);
  if (!item) return null;

  let userCount = 0;
  for (const bm of bookmarksById.values()) {
    if (bm.userId === userId) userCount++;
  }
  if (userCount >= MAX_BOOKMARKS_PER_USER || bookmarksById.size >= MAX_TOTAL_BOOKMARKS) {
    return null;
  }

  const id = `bm_${crypto.randomBytes(16).toString("hex")}`;
  const stored: StoredBookmark = {
    id,
    userId,
    mediaItemId: item.id,
    timestampSeconds: Math.min(Math.floor(input.timestampSeconds), item.durationSeconds),
    note: input.note,
    createdAt: new Date().toISOString(),
  };
  bookmarksById.set(id, stored);

  return {
    id: stored.id,
    mediaItemId: stored.mediaItemId,
    timestampSeconds: stored.timestampSeconds,
    note: stored.note,
    createdAt: stored.createdAt,
  };
}

export function deleteUserBookmark(
  userId: string,
  bookmarkId: string
): { status: "deleted" | "not_found" | "forbidden" } {
  const existing = bookmarksById.get(bookmarkId);
  if (!existing) return { status: "not_found" };
  if (existing.userId !== userId) {
    // Anti-IDOR: block deletion of another user's bookmark
    return { status: "forbidden" };
  }
  bookmarksById.delete(bookmarkId);
  return { status: "deleted" };
}

// === PLAYLISTS (Public read or own read; write strictly owner-only — Anti-IDOR) ===
export function listAccessiblePlaylists(userId: string): Playlist[] {
  const result: Playlist[] = [];
  for (const pl of playlistsById.values()) {
    if (pl.isPublic || pl.userId === userId) {
      result.push(pl);
    }
  }
  return result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function createUserPlaylist(
  userId: string,
  input: { title: string; description: string; isPublic: boolean; itemIds: string[] }
): Playlist | null {
  let userCount = 0;
  for (const pl of playlistsById.values()) {
    if (pl.userId === userId) userCount++;
  }
  if (userCount >= MAX_PLAYLISTS_PER_USER || playlistsById.size >= MAX_TOTAL_PLAYLISTS) {
    return null;
  }

  const id = `pl_${crypto.randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  const validItems = input.itemIds.filter((itemId) => Boolean(getMediaById(itemId)));

  const playlist: Playlist = {
    id,
    userId,
    title: input.title,
    description: input.description,
    coverUrl: "/media/covers/playlist-focus.svg",
    dominantColor: "#60A5FA",
    isPublic: input.isPublic,
    itemIds: validItems,
    createdAt: now,
    updatedAt: now,
  };
  playlistsById.set(id, playlist);
  return playlist;
}

export function updateUserPlaylist(
  userId: string,
  playlistId: string,
  patch: { title?: string; description?: string; itemIds?: string[] }
):
  | { status: "ok"; playlist: Playlist }
  | { status: "not_found" }
  | { status: "forbidden" } {
  const existing = playlistsById.get(playlistId);
  if (!existing) return { status: "not_found" };
  if (existing.userId !== userId) {
    // Anti-IDOR: prevent modifying another user's playlist
    return { status: "forbidden" };
  }

  const updated: Playlist = {
    ...existing,
    title: patch.title ?? existing.title,
    description: patch.description ?? existing.description,
    itemIds:
      patch.itemIds !== undefined
        ? patch.itemIds.filter((id) => Boolean(getMediaById(id)))
        : existing.itemIds,
    updatedAt: new Date().toISOString(),
  };
  playlistsById.set(playlistId, updated);
  return { status: "ok", playlist: updated };
}
