"use client";

import { create } from "zustand";
import {
  ENRICHED_CATALOG,
  INITIAL_BOOKMARKS,
  INITIAL_PLAYBACK_PROGRESS,
  INITIAL_PLAYLISTS,
  getMediaById,
} from "@/data/catalog";
import {
  deleteLocalTrackRecord,
  isPlayableClientMediaUrl,
  loadAllLocalTracks,
  updateLocalTrackLyrics,
} from "@/lib/media/localMediaDb";
import { isSafeMediaUrl, sanitizeText } from "@/lib/security/sanitize";
import type {
  EnrichedMediaItem,
  MediaMode,
  PlaybackRate,
  Playlist,
  RepeatMode,
  SynchronizedLyrics,
  UserBookmark,
  UserPlaybackProgress,
  VisualizerMode,
} from "@/types/media";

export type ContextPanelTab = "queue" | "lyrics" | "chapters" | null;
export type NowPlayingTab = "lyrics" | "queue" | "visualizer" | "chapters";

const STORAGE_KEY = "musify_user_state_v1";

interface PersistedUserState {
  progressByMediaId: Record<string, UserPlaybackProgress>;
  bookmarks: UserBookmark[];
  playlists: Playlist[];
  likedIds: string[];
  volume: number;
  visualizerMode: VisualizerMode;
}

function loadPersistedState(): Partial<PersistedUserState> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedUserState>;
    if (!parsed || typeof parsed !== "object") return {};

    // Defensive validation of persisted client data
    const safeVolume =
      typeof parsed.volume === "number" &&
      Number.isFinite(parsed.volume) &&
      parsed.volume >= 0 &&
      parsed.volume <= 1
        ? parsed.volume
        : 0.85;

    const safeViz: VisualizerMode =
      parsed.visualizerMode === "fl_studio" ||
      parsed.visualizerMode === "wave" ||
      parsed.visualizerMode === "bars" ||
      parsed.visualizerMode === "orb"
        ? parsed.visualizerMode
        : "fl_studio";

    const safeLiked = Array.isArray(parsed.likedIds)
      ? parsed.likedIds.filter((id): id is string => typeof id === "string").slice(0, 500)
      : [];

    const safeBookmarks: UserBookmark[] = Array.isArray(parsed.bookmarks)
      ? parsed.bookmarks
          .filter(
            (b): b is UserBookmark =>
              Boolean(b) &&
              typeof b.id === "string" &&
              typeof b.mediaItemId === "string" &&
              typeof b.timestampSeconds === "number" &&
              Number.isFinite(b.timestampSeconds) &&
              b.timestampSeconds >= 0
          )
          .map((b) => ({
            ...b,
            note: sanitizeText(String(b.note ?? ""), 500),
          }))
          .slice(0, 300)
      : INITIAL_BOOKMARKS;

    const safePlaylists: Playlist[] = Array.isArray(parsed.playlists)
      ? parsed.playlists
          .filter(
            (p): p is Playlist =>
              Boolean(p) &&
              typeof p.id === "string" &&
              typeof p.title === "string" &&
              Array.isArray(p.itemIds)
          )
          .map((p) => ({
            ...p,
            title: sanitizeText(p.title, 100) || "Playlist sem título",
            description: sanitizeText(String(p.description ?? ""), 300),
            coverUrl: isSafeMediaUrl(p.coverUrl)
              ? p.coverUrl
              : "/media/covers/playlist-focus.svg",
          }))
          .slice(0, 100)
      : INITIAL_PLAYLISTS;

    const safeProgress: Record<string, UserPlaybackProgress> = {
      ...INITIAL_PLAYBACK_PROGRESS,
    };
    if (parsed.progressByMediaId && typeof parsed.progressByMediaId === "object") {
      const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);
      for (const [key, entry] of Object.entries(parsed.progressByMediaId)) {
        if (forbiddenKeys.has(key) || !entry || typeof entry !== "object") continue;
        if (
          typeof entry.mediaItemId === "string" &&
          typeof entry.collectionId === "string" &&
          typeof entry.positionSeconds === "number" &&
          Number.isFinite(entry.positionSeconds) &&
          entry.positionSeconds >= 0 &&
          typeof entry.playbackRate === "number" &&
          Number.isFinite(entry.playbackRate)
        ) {
          safeProgress[key] = {
            mediaItemId: entry.mediaItemId,
            collectionId: entry.collectionId,
            positionSeconds: Math.min(entry.positionSeconds, 86400),
            playbackRate: Math.min(Math.max(entry.playbackRate, 0.5), 3),
            isCompleted: Boolean(entry.isCompleted),
            lastPlayedAt:
              typeof entry.lastPlayedAt === "string"
                ? entry.lastPlayedAt
                : new Date().toISOString(),
          };
        }
      }
    }

    return {
      progressByMediaId: safeProgress,
      bookmarks: safeBookmarks,
      playlists: safePlaylists,
      likedIds: safeLiked,
      volume: safeVolume,
      visualizerMode: safeViz,
    };
  } catch {
    return {};
  }
}

function savePersistedState(state: PersistedUserState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export interface SeekRequest {
  time: number;
  nonce: number;
}

export interface PlayerStore {
  // Core playback state
  currentTrackId: string;
  queue: string[];
  queueIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  seekRequest: SeekRequest | null;
  volume: number;
  isMuted: boolean;
  playbackRate: PlaybackRate;
  isShuffled: boolean;
  repeatMode: RepeatMode;
  mediaMode: MediaMode;
  visualizerMode: VisualizerMode;
  mediaError: string | null;
  spotifyEmbedTrackId: string | null;

  // UI & layout state
  contextPanel: ContextPanelTab;
  isLyricsFullscreen: boolean;
  nowPlayingTab: NowPlayingTab;
  isMobilePlayerOpen: boolean;
  isSidebarCollapsed: boolean;
  isSleepTimerOpen: boolean;

  // Sleep Timer
  sleepTimerEndsAt: number | null;
  sleepAtTrackEnd: boolean;

  // Persisted user data
  customItems: EnrichedMediaItem[];
  localStorageBytes: number;
  localLibraryLoaded: boolean;
  progressByMediaId: Record<string, UserPlaybackProgress>;
  bookmarks: UserBookmark[];
  playlists: Playlist[];
  likedIds: string[];
  hasHydrated: boolean;

  // Actions
  hydrateFromStorage: () => void;
  hydrateLocalLibrary: () => Promise<void>;
  registerImportedItem: (item: EnrichedMediaItem, addedBytes?: number) => void;
  registerSpotifyItems: (items: EnrichedMediaItem[]) => void;
  importSpotifyPlaylist: (
    title: string,
    description: string,
    coverUrl: string,
    tracks: EnrichedMediaItem[]
  ) => Playlist | null;
  removeImportedItem: (mediaId: string) => Promise<void>;
  attachLyricsToTrack: (mediaId: string, lyrics: SynchronizedLyrics) => Promise<void>;
  resolveTrack: (mediaId: string) => EnrichedMediaItem | undefined;
  getAllItems: () => EnrichedMediaItem[];
  getCurrentTrack: () => EnrichedMediaItem;
  playTrack: (
    mediaId: string,
    options?: {
      queueIds?: string[];
      startAtSeconds?: number;
      forceAudioMode?: boolean;
      autoPlay?: boolean;
    }
  ) => void;
  togglePlay: () => void;
  setIsPlaying: (playing: boolean) => void;
  setCurrentTime: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  requestSeek: (seconds: number) => void;
  clearSeekRequest: () => void;
  seekRelative: (deltaSeconds: number) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: PlaybackRate) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setMediaMode: (mode: MediaMode) => void;
  toggleMediaMode: () => void;
  setVisualizerMode: (mode: VisualizerMode) => void;
  setMediaError: (err: string | null) => void;
  setSpotifyEmbedTrackId: (trackId: string | null) => void;

  // Queue management
  addToQueueNext: (mediaId: string) => void;
  addToQueueEnd: (mediaId: string) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearUpcomingQueue: () => void;

  // Progress, Bookmarks, Playlists, Favorites
  saveProgress: (mediaId: string, positionSeconds: number, isCompleted?: boolean) => void;
  addBookmark: (mediaId: string, timestampSeconds: number, note: string) => void;
  removeBookmark: (bookmarkId: string) => void;
  toggleLike: (mediaId: string) => void;
  createPlaylist: (title: string, description?: string, initialItemIds?: string[]) => Playlist | null;
  addTrackToPlaylist: (playlistId: string, mediaId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, mediaId: string) => void;

  // Sleep Timer
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepAtTrackEnd: (enabled: boolean) => void;

  // UI controls
  setContextPanel: (tab: ContextPanelTab) => void;
  toggleContextPanel: (tab: Exclude<ContextPanelTab, null>) => void;
  setLyricsFullscreen: (open: boolean) => void;
  openNowPlaying: (tab?: NowPlayingTab) => void;
  closeNowPlaying: () => void;
  setNowPlayingTab: (tab: NowPlayingTab) => void;
  setMobilePlayerOpen: (open: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setSleepTimerOpen: (open: boolean) => void;
}

const DEFAULT_QUEUE = ENRICHED_CATALOG.filter((m) => m.type === "music").map((m) => m.id);

function persistSnapshot(get: () => PlayerStore) {
  const s = get();
  savePersistedState({
    progressByMediaId: s.progressByMediaId,
    bookmarks: s.bookmarks,
    playlists: s.playlists,
    likedIds: s.likedIds,
    volume: s.volume,
    visualizerMode: s.visualizerMode,
  });
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  currentTrackId: DEFAULT_QUEUE[0] ?? "mus-01",
  queue: DEFAULT_QUEUE,
  queueIndex: 0,
  isPlaying: false,
  currentTime: 0,
  duration: getMediaById(DEFAULT_QUEUE[0] ?? "mus-01")?.durationSeconds ?? 48,
  seekRequest: null,
  volume: 0.85,
  isMuted: false,
  playbackRate: 1,
  isShuffled: false,
  repeatMode: "off",
  mediaMode: "audio",
  visualizerMode: "fl_studio",
  mediaError: null,
  spotifyEmbedTrackId: null,

  contextPanel: null,
  isLyricsFullscreen: false,
  nowPlayingTab: "lyrics",
  isMobilePlayerOpen: false,
  isSidebarCollapsed: false,
  isSleepTimerOpen: false,

  sleepTimerEndsAt: null,
  sleepAtTrackEnd: false,

  customItems: [],
  localStorageBytes: 0,
  localLibraryLoaded: false,
  progressByMediaId: INITIAL_PLAYBACK_PROGRESS,
  bookmarks: INITIAL_BOOKMARKS,
  playlists: INITIAL_PLAYLISTS,
  likedIds: ["mus-01", "mus-02", "book-01-ch1"],
  hasHydrated: false,

  hydrateFromStorage: () => {
    if (get().hasHydrated) return;
    const restored = loadPersistedState();
    set((state) => ({
      ...state,
      ...restored,
      hasHydrated: true,
    }));
    void get().hydrateLocalLibrary();
  },

  hydrateLocalLibrary: async () => {
    if (get().localLibraryLoaded) return;
    try {
      const { items, totalBytes } = await loadAllLocalTracks();
      set({
        customItems: items,
        localStorageBytes: totalBytes,
        localLibraryLoaded: true,
      });
    } catch {
      set({ localLibraryLoaded: true });
    }
  },

  registerImportedItem: (item, addedBytes = 0) => {
    set((state) => {
      const withoutDup = state.customItems.filter((x) => x.id !== item.id);
      return {
        customItems: [item, ...withoutDup],
        localStorageBytes: state.localStorageBytes + Math.max(0, addedBytes),
      };
    });
  },

  registerSpotifyItems: (items) => {
    if (items.length === 0) return;
    set((state) => {
      const incomingMap = new Map(items.map((item) => [item.id, item]));
      const remaining = state.customItems.filter((x) => !incomingMap.has(x.id));
      return {
        customItems: [...items, ...remaining],
      };
    });
  },

  importSpotifyPlaylist: (title, description, coverUrl, tracks) => {
    const safeTitle = sanitizeText(title, 100);
    if (!safeTitle || tracks.length === 0) return null;
    get().registerSpotifyItems(tracks);
    const now = new Date().toISOString();
    const playlist: Playlist = {
      id: `pl_sp_${Date.now()}`,
      userId: "user-demo",
      title: safeTitle,
      description: sanitizeText(description, 300) || "Importada do Spotify",
      coverUrl: isSafeMediaUrl(coverUrl) ? coverUrl : "/media/covers/playlist-focus.svg",
      dominantColor: "#1DB954",
      isPublic: false,
      itemIds: tracks.map((t) => t.id),
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({ playlists: [playlist, ...state.playlists] }));
    persistSnapshot(get);
    return playlist;
  },

  removeImportedItem: async (mediaId) => {
    await deleteLocalTrackRecord(mediaId);
    set((state) => {
      const nextCustom = state.customItems.filter((x) => x.id !== mediaId);
      const nextQueue = state.queue.filter((id) => id !== mediaId);
      const isRemovingCurrent = state.currentTrackId === mediaId;
      const fallbackId = nextQueue[0] ?? ENRICHED_CATALOG[0]!.id;
      return {
        customItems: nextCustom,
        queue: nextQueue.length > 0 ? nextQueue : [fallbackId],
        queueIndex: isRemovingCurrent ? 0 : Math.min(state.queueIndex, Math.max(0, nextQueue.length - 1)),
        currentTrackId: isRemovingCurrent ? fallbackId : state.currentTrackId,
        isPlaying: isRemovingCurrent ? false : state.isPlaying,
      };
    });
    // Refresh exact byte total in background
    try {
      const { totalBytes } = await loadAllLocalTracks();
      set({ localStorageBytes: totalBytes });
    } catch {
      // ignore
    }
  },

  attachLyricsToTrack: async (mediaId, lyrics) => {
    const isCustom = get().customItems.some((x) => x.id === mediaId);
    if (isCustom) {
      await updateLocalTrackLyrics(mediaId, lyrics).catch(() => null);
      set((state) => ({
        customItems: state.customItems.map((item) =>
          item.id === mediaId ? { ...item, lyrics } : item
        ),
      }));
    }
  },

  resolveTrack: (mediaId) => {
    const custom = get().customItems.find((m) => m.id === mediaId);
    if (custom) return custom;
    return getMediaById(mediaId);
  },

  getAllItems: () => {
    return [...get().customItems, ...ENRICHED_CATALOG];
  },

  getCurrentTrack: () => {
    const track = get().resolveTrack(get().currentTrackId);
    return track ?? ENRICHED_CATALOG[0]!;
  },

  playTrack: (mediaId, options) => {
    const target = get().resolveTrack(mediaId);
    if (!target) {
      set({ mediaError: "Item de mídia não encontrado no catálogo." });
      return;
    }

    if (!isPlayableClientMediaUrl(target.audioUrl)) {
      set({ mediaError: "URL de áudio bloqueada por política de segurança." });
      return;
    }

    const state = get();

    // Save current track progress before switching
    if (state.currentTrackId && state.currentTime > 1) {
      state.saveProgress(state.currentTrackId, state.currentTime);
    }

    const nextQueue =
      options?.queueIds && options.queueIds.length > 0
        ? options.queueIds
        : state.queue.includes(mediaId)
          ? state.queue
          : [mediaId, ...state.queue];

    const nextIndex = Math.max(0, nextQueue.indexOf(mediaId));

    // Resume saved position automatically for audiobooks & podcasts unless startAtSeconds specified
    const savedProgress = state.progressByMediaId[mediaId];
    const shouldResumeSaved =
      options?.startAtSeconds === undefined &&
      (target.type === "audiobook_chapter" || target.type === "podcast_episode") &&
      savedProgress &&
      !savedProgress.isCompleted &&
      savedProgress.positionSeconds > 0 &&
      savedProgress.positionSeconds < target.durationSeconds - 2;

    const resumeTime =
      options?.startAtSeconds !== undefined
        ? Math.max(0, Math.min(options.startAtSeconds, target.durationSeconds))
        : shouldResumeSaved
          ? savedProgress.positionSeconds
          : 0;

    // Reset video mode if next track does not have a video clip
    const nextMediaMode: MediaMode =
      options?.forceAudioMode || !target.videoUrl ? "audio" : state.mediaMode;

    // Restore preferred speed for podcasts/audiobooks or reset to 1x for music
    const nextPlaybackRate: PlaybackRate =
      target.type === "music"
        ? 1
        : savedProgress &&
            ([0.75, 1, 1.25, 1.5, 2] as number[]).includes(savedProgress.playbackRate)
          ? (savedProgress.playbackRate as PlaybackRate)
          : state.playbackRate;

    set({
      currentTrackId: mediaId,
      queue: nextQueue,
      queueIndex: nextIndex,
      currentTime: resumeTime,
      duration: target.durationSeconds,
      seekRequest: { time: resumeTime, nonce: Date.now() + Math.random() },
      isPlaying: options?.autoPlay ?? true,
      mediaMode: nextMediaMode,
      playbackRate: nextPlaybackRate,
      mediaError: null,
    });
  },

  togglePlay: () => {
    set((s) => ({ isPlaying: !s.isPlaying, mediaError: null }));
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),

  setCurrentTime: (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    set({ currentTime: seconds });
  },

  setDuration: (seconds) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    set({ duration: seconds });
  },

  requestSeek: (seconds) => {
    const safeDuration = get().duration || 1;
    const clamped = Math.max(0, Math.min(seconds, safeDuration));
    set({
      currentTime: clamped,
      seekRequest: { time: clamped, nonce: Date.now() + Math.random() },
    });
  },

  clearSeekRequest: () => set({ seekRequest: null }),

  seekRelative: (deltaSeconds) => {
    const { currentTime, requestSeek } = get();
    requestSeek(currentTime + deltaSeconds);
  },

  nextTrack: () => {
    const state = get();
    if (state.sleepAtTrackEnd) {
      set({ isPlaying: false, sleepAtTrackEnd: false });
      return;
    }

    if (state.queue.length === 0) return;

    if (state.repeatMode === "one") {
      state.requestSeek(0);
      set({ isPlaying: true });
      return;
    }

    let nextIdx: number;
    if (state.isShuffled && state.queue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * state.queue.length);
      } while (nextIdx === state.queueIndex);
    } else {
      nextIdx = state.queueIndex + 1;
    }

    if (nextIdx >= state.queue.length) {
      if (state.repeatMode === "all") {
        nextIdx = 0;
      } else {
        set({ isPlaying: false });
        return;
      }
    }

    const nextId = state.queue[nextIdx];
    if (nextId) {
      state.playTrack(nextId, { queueIds: state.queue, autoPlay: true });
    }
  },

  prevTrack: () => {
    const state = get();
    if (state.currentTime > 4) {
      state.requestSeek(0);
      return;
    }

    if (state.queue.length === 0) return;
    const prevIdx =
      state.queueIndex > 0
        ? state.queueIndex - 1
        : state.repeatMode === "all"
          ? state.queue.length - 1
          : 0;
    const prevId = state.queue[prevIdx];
    if (prevId) {
      state.playTrack(prevId, { queueIds: state.queue, autoPlay: true });
    }
  },

  setVolume: (volume) => {
    const clamped = Math.max(0, Math.min(1, volume));
    set({ volume: clamped, isMuted: clamped === 0 });
    persistSnapshot(get);
  },

  toggleMute: () => {
    set((s) => ({
      isMuted: !s.isMuted,
      volume: s.isMuted && s.volume === 0 ? 0.6 : s.volume,
    }));
  },

  setPlaybackRate: (rate) => {
    set({ playbackRate: rate });
    const { currentTrackId, currentTime, saveProgress } = get();
    saveProgress(currentTrackId, currentTime);
  },

  toggleShuffle: () => set((s) => ({ isShuffled: !s.isShuffled })),

  cycleRepeat: () =>
    set((s) => ({
      repeatMode:
        s.repeatMode === "off" ? "all" : s.repeatMode === "all" ? "one" : "off",
    })),

  setMediaMode: (mode) => {
    const track = get().getCurrentTrack();
    if (mode === "video" && (!track.videoUrl || !isPlayableClientMediaUrl(track.videoUrl))) {
      return;
    }
    set({ mediaMode: mode });
  },

  toggleMediaMode: () => {
    const state = get();
    const track = state.getCurrentTrack();
    if (state.mediaMode === "audio") {
      if (track.videoUrl && isPlayableClientMediaUrl(track.videoUrl)) {
        set({ mediaMode: "video" });
      }
    } else {
      set({ mediaMode: "audio" });
    }
  },

  setVisualizerMode: (mode) => {
    set({ visualizerMode: mode });
    persistSnapshot(get);
  },

  setMediaError: (err) => set({ mediaError: err }),
  setSpotifyEmbedTrackId: (trackId) => set({ spotifyEmbedTrackId: trackId }),

  addToQueueNext: (mediaId) => {
    if (!get().resolveTrack(mediaId)) return;
    set((state) => {
      const nextQueue = [...state.queue];
      const existingIdx = nextQueue.indexOf(mediaId);
      let adjustedQueueIndex = state.queueIndex;

      if (existingIdx !== -1 && existingIdx !== state.queueIndex) {
        nextQueue.splice(existingIdx, 1);
        if (existingIdx < adjustedQueueIndex) {
          adjustedQueueIndex -= 1;
        }
      }

      if (nextQueue[adjustedQueueIndex] !== mediaId) {
        nextQueue.splice(adjustedQueueIndex + 1, 0, mediaId);
      }

      return { queue: nextQueue, queueIndex: adjustedQueueIndex };
    });
  },

  addToQueueEnd: (mediaId) => {
    if (!get().resolveTrack(mediaId)) return;
    set((state) => {
      if (state.queue.includes(mediaId)) return state;
      return { queue: [...state.queue, mediaId] };
    });
  },

  removeFromQueue: (index) => {
    set((state) => {
      if (index < 0 || index >= state.queue.length || index === state.queueIndex) {
        return state;
      }
      const nextQueue = state.queue.filter((_, idx) => idx !== index);
      const nextIndex = index < state.queueIndex ? state.queueIndex - 1 : state.queueIndex;
      return { queue: nextQueue, queueIndex: nextIndex };
    });
  },

  reorderQueue: (fromIndex, toIndex) => {
    set((state) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.queue.length ||
        toIndex >= state.queue.length
      ) {
        return state;
      }
      const currentId = state.queue[state.queueIndex];
      const nextQueue = [...state.queue];
      const [moved] = nextQueue.splice(fromIndex, 1);
      if (!moved) return state;
      nextQueue.splice(toIndex, 0, moved);
      const nextIndex = currentId ? Math.max(0, nextQueue.indexOf(currentId)) : state.queueIndex;
      return { queue: nextQueue, queueIndex: nextIndex };
    });
  },

  clearUpcomingQueue: () => {
    set((state) => {
      const current = state.queue[state.queueIndex];
      if (!current) return state;
      return { queue: [current], queueIndex: 0 };
    });
  },

  saveProgress: (mediaId, positionSeconds, isCompleted = false) => {
    const item = get().resolveTrack(mediaId);
    if (!item || !Number.isFinite(positionSeconds) || positionSeconds < 0) return;

    const clamped = Math.min(Math.floor(positionSeconds), item.durationSeconds);
    const completed = isCompleted || clamped >= item.durationSeconds - 2;

    set((state) => ({
      progressByMediaId: {
        ...state.progressByMediaId,
        [mediaId]: {
          mediaItemId: mediaId,
          collectionId: item.collectionId,
          positionSeconds: completed ? 0 : clamped,
          playbackRate: state.playbackRate,
          isCompleted: completed,
          lastPlayedAt: new Date().toISOString(),
        },
      },
    }));
    persistSnapshot(get);
  },

  addBookmark: (mediaId, timestampSeconds, note) => {
    if (!get().resolveTrack(mediaId)) return;
    const cleanNote = sanitizeText(note, 500) || "Marcador salvo";
    const bookmark: UserBookmark = {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mediaItemId: mediaId,
      timestampSeconds: Math.max(0, Math.floor(timestampSeconds)),
      note: cleanNote,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ bookmarks: [bookmark, ...state.bookmarks] }));
    persistSnapshot(get);
  },

  removeBookmark: (bookmarkId) => {
    set((state) => ({
      bookmarks: state.bookmarks.filter((b) => b.id !== bookmarkId),
    }));
    persistSnapshot(get);
  },

  toggleLike: (mediaId) => {
    set((state) => {
      const exists = state.likedIds.includes(mediaId);
      return {
        likedIds: exists
          ? state.likedIds.filter((id) => id !== mediaId)
          : [mediaId, ...state.likedIds],
      };
    });
    persistSnapshot(get);
  },

  createPlaylist: (title, description = "", initialItemIds = []) => {
    const safeTitle = sanitizeText(title, 100);
    if (!safeTitle) return null;
    const safeDesc = sanitizeText(description, 300);
    const now = new Date().toISOString();

    const playlist: Playlist = {
      id: `pl-${Date.now()}`,
      userId: "user-demo",
      title: safeTitle,
      description: safeDesc || "Playlist criada no Musify",
      coverUrl: "/media/covers/playlist-focus.svg",
      dominantColor: "#60A5FA",
      isPublic: false,
      itemIds: initialItemIds.filter((id) => Boolean(get().resolveTrack(id))),
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({ playlists: [playlist, ...state.playlists] }));
    persistSnapshot(get);
    return playlist;
  },

  addTrackToPlaylist: (playlistId, mediaId) => {
    if (!get().resolveTrack(mediaId)) return;
    set((state) => ({
      playlists: state.playlists.map((pl) =>
        pl.id === playlistId && !pl.itemIds.includes(mediaId)
          ? {
              ...pl,
              itemIds: [...pl.itemIds, mediaId],
              updatedAt: new Date().toISOString(),
            }
          : pl
      ),
    }));
    persistSnapshot(get);
  },

  removeTrackFromPlaylist: (playlistId, mediaId) => {
    set((state) => ({
      playlists: state.playlists.map((pl) =>
        pl.id === playlistId
          ? {
              ...pl,
              itemIds: pl.itemIds.filter((id) => id !== mediaId),
              updatedAt: new Date().toISOString(),
            }
          : pl
      ),
    }));
    persistSnapshot(get);
  },

  setSleepTimerMinutes: (minutes) => {
    if (minutes === null || minutes <= 0) {
      set({ sleepTimerEndsAt: null, sleepAtTrackEnd: false });
      return;
    }
    set({
      sleepTimerEndsAt: Date.now() + minutes * 60 * 1000,
      sleepAtTrackEnd: false,
    });
  },

  setSleepAtTrackEnd: (enabled) => {
    set({
      sleepAtTrackEnd: enabled,
      sleepTimerEndsAt: enabled ? null : get().sleepTimerEndsAt,
    });
  },

  setContextPanel: (tab) => set({ contextPanel: tab }),

  toggleContextPanel: (tab) =>
    set((state) => ({
      contextPanel: state.contextPanel === tab ? null : tab,
    })),

  setLyricsFullscreen: (open) =>
    set({
      isLyricsFullscreen: open,
      isMobilePlayerOpen: open,
      ...(open ? { nowPlayingTab: "lyrics" as NowPlayingTab } : {}),
    }),
  openNowPlaying: (tab) => {
    const track = get().getCurrentTrack();
    const defaultTab: NowPlayingTab =
      tab ??
      (track.type === "music"
        ? "lyrics"
        : track.chapters.length > 0
          ? "chapters"
          : "queue");
    set({
      isLyricsFullscreen: true,
      isMobilePlayerOpen: true,
      nowPlayingTab: defaultTab,
    });
  },
  closeNowPlaying: () =>
    set({ isLyricsFullscreen: false, isMobilePlayerOpen: false }),
  setNowPlayingTab: (tab) => set({ nowPlayingTab: tab }),
  setMobilePlayerOpen: (open) =>
    set({ isMobilePlayerOpen: open, isLyricsFullscreen: open }),
  toggleSidebarCollapsed: () =>
    set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setSleepTimerOpen: (open) => set({ isSleepTimerOpen: open }),
}));
