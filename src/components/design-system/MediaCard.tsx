"use client";

import { Film, Pause, Play } from "lucide-react";
import type { EnrichedMediaItem } from "@/types/media";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration } from "@/lib/security/sanitize";

export interface MediaCardProps {
  item: EnrichedMediaItem;
  isActive?: boolean;
  isPlaying?: boolean;
  progressSeconds?: number;
  onPlay: (item: EnrichedMediaItem) => void;
  onSelect?: (item: EnrichedMediaItem) => void;
}

/**
 * Frameless editorial media tile (Apple Music / SoundCloud style):
 * - Artwork is clean and unobstructed (zero floating colorful badges stamped on top).
 * - Crisp rounded-lg cover + subtle hover play button + restrained typography below.
 */
export function MediaCard({
  item,
  isActive = false,
  isPlaying = false,
  progressSeconds,
  onPlay,
  onSelect,
}: MediaCardProps) {
  const coverSrc = resolvePlayableClientUrl(item.resolvedCoverUrl);
  const hasProgress =
    typeof progressSeconds === "number" &&
    progressSeconds > 0 &&
    item.durationSeconds > 0;
  const progressPct = hasProgress
    ? Math.min(100, Math.round((progressSeconds / item.durationSeconds) * 100))
    : 0;

  return (
    <article
      onClick={() => (onSelect ? onSelect(item) : onPlay(item))}
      className="group flex cursor-pointer flex-col"
    >
      {/* Clean frameless cover artwork */}
      <div className="relative mb-2.5 aspect-square w-full overflow-hidden rounded-lg bg-[#1C1C20] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverSrc}
          alt={`Capa de ${item.title}`}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:brightness-90"
        />

        {/* Subtle bottom-left play button on hover or active */}
        <button
          type="button"
          aria-label={isActive && isPlaying ? `Pausar ${item.title}` : `Reproduzir ${item.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onPlay(item);
          }}
          className={[
            "absolute bottom-2.5 left-2.5 flex h-9 w-9 items-center justify-center rounded-full shadow-lg transition-all duration-150",
            isActive
              ? "opacity-100 bg-[#FA2D48] text-white"
              : "opacity-0 group-hover:opacity-100 bg-black/75 text-white backdrop-blur-md hover:scale-105 hover:bg-[#FA2D48]",
          ].join(" ")}
        >
          {isActive && isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          )}
        </button>

        {/* Playback progress hairline for podcasts / audiobooks */}
        {hasProgress && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div
              className="h-full bg-[#FF5500]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Crisp editorial metadata directly below cover */}
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-1.5">
          <h3
            className={[
              "truncate text-[13px] font-medium leading-snug",
              isActive ? "text-[#FA2D48]" : "text-[#F5F5F7]",
            ].join(" ")}
          >
            {item.title}
          </h3>
          {item.videoUrl && (
            <Film
              className="h-3 w-3 shrink-0 text-[#A1A1AA]"
              aria-label="Possui videoclipe"
            />
          )}
        </div>
        <p className="truncate text-xs text-[#A1A1AA]">{item.creator.name}</p>
        {hasProgress && (
          <p className="font-mono text-[11px] tabular-nums text-[#71717A]">
            {formatDuration(progressSeconds)} de {formatDuration(item.durationSeconds)}
          </p>
        )}
      </div>
    </article>
  );
}
