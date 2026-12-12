"use client";

import { BookOpen, Film, Mic, Music2 } from "lucide-react";
import type { MediaType } from "@/types/media";

export interface FormatBadgeProps {
  type: MediaType | "video";
  compact?: boolean;
}

const CONFIG: Record<
  FormatBadgeProps["type"],
  { label: string; icon: typeof Music2; colorClass: string }
> = {
  music: {
    label: "Música",
    icon: Music2,
    colorClass: "bg-amber-400/12 text-amber-200 border-amber-300/20",
  },
  podcast_episode: {
    label: "Podcast",
    icon: Mic,
    colorClass: "bg-sky-400/12 text-sky-200 border-sky-300/20",
  },
  audiobook_chapter: {
    label: "Audiolivro",
    icon: BookOpen,
    colorClass: "bg-violet-400/12 text-violet-200 border-violet-300/20",
  },
  video: {
    label: "Videoclipe",
    icon: Film,
    colorClass: "bg-emerald-400/12 text-emerald-200 border-emerald-300/20",
  },
};

export function FormatBadge({ type, compact = false }: FormatBadgeProps) {
  const { label, icon: Icon, colorClass } = CONFIG[type];

  return (
    <span
      className={[
        "inline-flex items-center gap-1 rounded-full border font-medium tracking-wide",
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs",
        colorClass,
      ].join(" ")}
    >
      <Icon className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
