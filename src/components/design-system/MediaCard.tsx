"use client";

import { motion } from "framer-motion";
import { Film, Pause, Play } from "lucide-react";
import type { EnrichedMediaItem } from "@/types/media";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration } from "@/lib/security/sanitize";
import { FormatBadge } from "./FormatBadge";

export interface MediaCardProps {
  item: EnrichedMediaItem;
  isActive?: boolean;
  isPlaying?: boolean;
  progressSeconds?: number;
  onPlay: (item: EnrichedMediaItem) => void;
  onSelect?: (item: EnrichedMediaItem) => void;
}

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
    <motion.article
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 360, damping: 28 }}
      onClick={() => (onSelect ? onSelect(item) : onPlay(item))}
      className={[
        "group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl p-3.5 transition-colors duration-200",
        "glass-subtle hover:border-white/20 hover:bg-white/[0.06]",
        isActive ? "border-white/25 bg-white/[0.08]" : "",
      ].join(" ")}
    >
      {/* Cover artwork */}
      <div className="relative mb-3.5 aspect-square w-full overflow-hidden rounded-xl bg-[#161A25]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverSrc}
          alt={`Capa de ${item.title}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />

        {/* Subtle gradient overlay */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-80" />

        {/* Format + Video badges */}
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
          <FormatBadge type={item.type} compact />
          {item.videoUrl && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/25 bg-black/60 px-2 py-0.5 text-[10px] font-medium text-emerald-200 backdrop-blur-md">
              <Film className="h-2.5 w-2.5" aria-hidden="true" />
              Clipe
            </span>
          )}
        </div>

        {/* Floating Play/Pause trigger */}
        <button
          type="button"
          aria-label={isActive && isPlaying ? `Pausar ${item.title}` : `Reproduzir ${item.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onPlay(item);
          }}
          className={[
            "absolute bottom-2.5 right-2.5 flex h-11 w-11 items-center justify-center rounded-full shadow-xl transition-all duration-200",
            isActive
              ? "translate-y-0 opacity-100 bg-white text-[#0B0D12]"
              : "translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 bg-white text-[#0B0D12] hover:scale-105",
          ].join(" ")}
        >
          {isActive && isPlaying ? (
            <Pause className="h-5 w-5 fill-current" />
          ) : (
            <Play className="h-5 w-5 translate-x-0.5 fill-current" />
          )}
        </button>

        {/* Playback progress bar for audiobooks / podcasts */}
        {hasProgress && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              className="h-full"
              style={{
                width: `${progressPct}%`,
                backgroundColor: item.dominantColor,
              }}
            />
          </div>
        )}
      </div>

      {/* Metadata */}
      <div className="flex flex-1 flex-col gap-1">
        <h3 className="line-clamp-1 font-display text-sm font-semibold text-[#F4F6FB]">
          {item.title}
        </h3>
        <p className="line-clamp-1 text-xs text-[#9CA4B8]">
          {item.creator.name} · {item.collection.title}
        </p>
        <div className="mt-auto flex items-center justify-between pt-2 text-[11px] text-[#697288]">
          <span className="truncate">{item.genre}</span>
          <span className="font-mono tabular-nums">
            {hasProgress
              ? `${formatDuration(progressSeconds)} / ${formatDuration(item.durationSeconds)}`
              : formatDuration(item.durationSeconds)}
          </span>
        </div>
      </div>
    </motion.article>
  );
}
