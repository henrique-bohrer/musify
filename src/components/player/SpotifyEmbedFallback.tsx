"use client";

import { ExternalLink, X } from "lucide-react";
import { usePlayerStore } from "@/store/usePlayerStore";

const SAFE_SPOTIFY_ID_REGEX = /^[A-Za-z0-9]{10,40}$/;

/**
 * Compact embedded Spotify player fallback for Spotify Free accounts or browsers without DRM.
 * Strictly validates track ID format before constructing the embed URL.
 */
export function SpotifyEmbedFallback() {
  const spotifyEmbedTrackId = usePlayerStore((s) => s.spotifyEmbedTrackId);
  const setSpotifyEmbedTrackId = usePlayerStore((s) => s.setSpotifyEmbedTrackId);

  if (!spotifyEmbedTrackId || !SAFE_SPOTIFY_ID_REGEX.test(spotifyEmbedTrackId)) {
    return null;
  }

  const embedUrl = `https://open.spotify.com/embed/track/${spotifyEmbedTrackId}?utm_source=generator&theme=0`;
  const openUrl = `https://open.spotify.com/track/${spotifyEmbedTrackId}`;

  return (
    <div className="fixed bottom-[88px] right-4 z-40 w-[calc(100%-32px)] max-w-[380px] overflow-hidden rounded-xl border border-white/15 bg-[#161619] shadow-2xl">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2 text-xs">
        <span className="font-medium text-[#F5F5F7]">
          Player Spotify (compatível com todos os planos)
        </span>
        <div className="flex items-center gap-1.5">
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir no Spotify"
            className="rounded p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            aria-label="Fechar player Spotify"
            onClick={() => setSpotifyEmbedTrackId(null)}
            className="rounded p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <iframe
        title="Reprodutor Spotify"
        src={embedUrl}
        width="100%"
        height="152"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        loading="lazy"
        className="block border-0 bg-[#161619]"
      />
    </div>
  );
}
