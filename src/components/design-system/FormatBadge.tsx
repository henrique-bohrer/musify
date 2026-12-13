"use client";

import type { MediaType } from "@/types/media";

export interface FormatBadgeProps {
  type: MediaType | "video";
  compact?: boolean;
}

const LABELS: Record<FormatBadgeProps["type"], string> = {
  music: "Música",
  podcast_episode: "Podcast",
  audiobook_chapter: "Audiolivro",
  video: "Videoclipe",
};

/**
 * Restrained editorial label (Apple Music kicker style — no glowing AI pill clutter).
 */
export function FormatBadge({ type, compact = false }: FormatBadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center font-semibold uppercase tracking-[0.12em] text-[#A1A1AA]",
        compact ? "text-[10px]" : "text-[11px]",
      ].join(" ")}
    >
      {LABELS[type]}
    </span>
  );
}
