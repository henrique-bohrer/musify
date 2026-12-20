export type MediaType = "music" | "podcast_episode" | "audiobook_chapter";
export type CollectionType = "album" | "single" | "podcast_show" | "audiobook";
export type CreatorRole = "artist" | "podcaster" | "author" | "narrator";
export type VisualizerMode = "fl_studio" | "wave" | "bars" | "orb";
export type MediaMode = "audio" | "video";
export type RepeatMode = "off" | "all" | "one";
export type PlaybackRate = 0.75 | 1 | 1.25 | 1.5 | 2;

export interface Creator {
  id: string;
  name: string;
  slug: string;
  role: CreatorRole;
  bio: string;
  imageUrl: string;
  verified: boolean;
}

export interface Collection {
  id: string;
  creatorId: string;
  title: string;
  slug: string;
  type: CollectionType;
  genre: string;
  description: string;
  coverUrl: string;
  dominantColor: string;
  secondaryColor: string;
  releaseDate: string;
  language: string;
  isExplicit: boolean;
}

export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
}

export interface LyricLine {
  timeMs: number;
  endTimeMs?: number;
  text: string;
  words?: LyricWord[];
}

export interface SynchronizedLyrics {
  id: string;
  mediaItemId: string;
  language: string;
  isSynced: boolean;
  lines: LyricLine[];
  sourceAttribution?: string;
}

export interface MediaChapter {
  id: string;
  mediaItemId: string;
  title: string;
  startSeconds: number;
  endSeconds?: number;
  chapterOrder: number;
}

export interface MediaItem {
  id: string;
  collectionId: string;
  creatorId: string;
  title: string;
  type: MediaType;
  genre: string;
  trackNumber: number;
  durationSeconds: number;
  audioUrl: string;
  videoUrl?: string;
  coverUrl?: string;
  description?: string;
  playCount: number;
  isExplicit?: boolean;
  source?: "catalog" | "local" | "spotify";
  spotifyUri?: string;
  externalUrl?: string;
}

export interface EnrichedMediaItem extends MediaItem {
  creator: Creator;
  collection: Collection;
  resolvedCoverUrl: string;
  dominantColor: string;
  secondaryColor: string;
  lyrics?: SynchronizedLyrics;
  chapters: MediaChapter[];
}

export interface UserPlaybackProgress {
  mediaItemId: string;
  collectionId: string;
  positionSeconds: number;
  playbackRate: number;
  isCompleted: boolean;
  lastPlayedAt: string;
}

export interface UserBookmark {
  id: string;
  mediaItemId: string;
  timestampSeconds: number;
  note: string;
  createdAt: string;
}

export interface Playlist {
  id: string;
  userId: string;
  title: string;
  description: string;
  coverUrl: string;
  dominantColor: string;
  isPublic: boolean;
  itemIds: string[];
  createdAt: string;
  updatedAt: string;
}
