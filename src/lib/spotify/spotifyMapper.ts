import { resolveSafeMediaUrl, sanitizeText } from "@/lib/security/sanitize";
import type { EnrichedMediaItem } from "@/types/media";

export interface RawSpotifyImage {
  url?: string;
}

export interface RawSpotifyArtist {
  id?: string;
  name?: string;
}

export interface RawSpotifyAlbum {
  id?: string;
  name?: string;
  release_date?: string;
  images?: RawSpotifyImage[];
}

export interface RawSpotifyTrack {
  id?: string;
  uri?: string;
  name?: string;
  duration_ms?: number;
  explicit?: boolean;
  preview_url?: string | null;
  track_number?: number;
  external_urls?: { spotify?: string };
  artists?: RawSpotifyArtist[];
  album?: RawSpotifyAlbum;
}

export interface RawSpotifyPlaylist {
  id?: string;
  name?: string;
  description?: string | null;
  images?: RawSpotifyImage[];
  tracks?: { total?: number };
  items?: { total?: number };
  owner?: { display_name?: string };
}

export interface MappedSpotifyPlaylistSummary {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  trackCount: number;
  ownerName: string;
}

const SPOTIFY_PALETTES = [
  { dominantColor: "#1DB954", secondaryColor: "#0EA5E9" },
  { dominantColor: "#E8845A", secondaryColor: "#7C3AED" },
  { dominantColor: "#38BDF8", secondaryColor: "#6366F1" },
  { dominantColor: "#A855F7", secondaryColor: "#EC4899" },
  { dominantColor: "#14B8A6", secondaryColor: "#3B82F6" },
  { dominantColor: "#F59E0B", secondaryColor: "#EF4444" },
];

function pickPalette(seed: string): { dominantColor: string; secondaryColor: string } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SPOTIFY_PALETTES[hash % SPOTIFY_PALETTES.length]!;
}

export function mapSpotifyTrackToEnrichedItem(
  track: RawSpotifyTrack | null | undefined
): EnrichedMediaItem | null {
  if (!track || !track.id || !track.uri || !/^spotify:track:[A-Za-z0-9]{10,40}$/.test(track.uri)) {
    return null;
  }

  const safeId = `sp_${track.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 40)}`;
  const title = sanitizeText(track.name ?? "Faixa Spotify", 120) || "Faixa Spotify";
  const artistNames =
    track.artists
      ?.map((a) => sanitizeText(a.name ?? "", 60))
      .filter(Boolean)
      .join(", ") || "Artista Spotify";
  const albumTitle = sanitizeText(track.album?.name ?? "Spotify", 100) || "Spotify";

  const rawCover = track.album?.images?.[0]?.url;
  const coverUrl = resolveSafeMediaUrl(rawCover, "/media/covers/default.svg");
  const previewUrl = track.preview_url
    ? resolveSafeMediaUrl(track.preview_url, "/media/audio/track-01.mp3")
    : "/media/audio/track-01.mp3";
  const externalUrl = track.external_urls?.spotify
    ? resolveSafeMediaUrl(track.external_urls.spotify, "") || undefined
    : undefined;

  const durationSeconds = Math.max(1, Math.round((track.duration_ms ?? 180_000) / 1000));
  const palette = pickPalette(`${track.id}:${albumTitle}`);
  const creatorId = `sp-cr-${track.artists?.[0]?.id ?? safeId}`;
  const collectionId = `sp-col-${track.album?.id ?? safeId}`;

  return {
    id: safeId,
    collectionId,
    creatorId,
    title,
    type: "music",
    genre: "Spotify",
    trackNumber: track.track_number ?? 1,
    durationSeconds,
    audioUrl: previewUrl,
    coverUrl,
    description: `Importado da sua conta Spotify · Álbum ${albumTitle}`,
    playCount: 0,
    isExplicit: Boolean(track.explicit),
    source: "spotify",
    spotifyUri: track.uri,
    externalUrl,
    creator: {
      id: creatorId,
      name: artistNames,
      slug: creatorId,
      role: "artist",
      bio: "Artista conectado via Spotify Web API.",
      imageUrl: coverUrl,
      verified: true,
    },
    collection: {
      id: collectionId,
      creatorId,
      title: albumTitle,
      slug: collectionId,
      type: "album",
      genre: "Spotify",
      description: "Álbum do catálogo Spotify.",
      coverUrl,
      dominantColor: palette.dominantColor,
      secondaryColor: palette.secondaryColor,
      releaseDate: sanitizeText(track.album?.release_date ?? "2026", 16),
      language: "auto",
      isExplicit: Boolean(track.explicit),
    },
    resolvedCoverUrl: coverUrl,
    dominantColor: palette.dominantColor,
    secondaryColor: palette.secondaryColor,
    chapters: [],
  };
}

export function mapSpotifyPlaylistSummary(
  pl: RawSpotifyPlaylist | null | undefined
): MappedSpotifyPlaylistSummary | null {
  if (!pl || !pl.id || !/^[A-Za-z0-9]{10,40}$/.test(pl.id)) return null;
  return {
    id: pl.id,
    name: sanitizeText(pl.name ?? "Playlist Spotify", 100) || "Playlist Spotify",
    description: sanitizeText(pl.description ?? "", 240),
    coverUrl: resolveSafeMediaUrl(pl.images?.[0]?.url, "/media/covers/playlist-focus.svg"),
    trackCount: Math.max(0, Number(pl.items?.total ?? pl.tracks?.total ?? 0)),
    ownerName: sanitizeText(pl.owner?.display_name ?? "Spotify", 60) || "Spotify",
  };
}
