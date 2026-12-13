"use client";

import { useMemo, useRef, useState } from "react";
import { formatDuration } from "@/lib/security/sanitize";

export interface WaveformScrubberProps {
  seed: string;
  currentTime: number;
  duration: number;
  isPlaying?: boolean;
  barCount?: number;
  height?: number;
  accentColor?: string;
  onSeek: (seconds: number) => void;
}

/**
 * SoundCloud-inspired interactive vertical bar waveform scrubber.
 * Deterministic acoustic envelope per track ID with played orange/coral fill and hover time preview.
 */
export function WaveformScrubber({
  seed,
  currentTime,
  duration,
  barCount = 72,
  height = 54,
  accentColor = "#FF5500",
  onSeek,
}: WaveformScrubberProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const bars = useMemo(() => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const list: number[] = [];
    for (let i = 0; i < barCount; i++) {
      h = Math.imul(h ^ (i + 17), 1664525) + 1013904223;
      const rand = ((h >>> 0) % 1000) / 1000;
      // Natural song dynamics: gentle intro/outro + fuller chorus mid-section
      const pos = i / (barCount - 1);
      const songArc = 0.35 + 0.65 * Math.sin(pos * Math.PI);
      const rhythmic = 0.65 + 0.35 * Math.sin(i * 0.65);
      const amp = Math.max(0.16, Math.min(1, (0.28 + rand * 0.72) * songArc * rhythmic));
      list.push(amp);
    }
    return list;
  }, [seed, barCount]);

  const safeDuration = duration > 0 ? duration : 1;
  const progressRatio = Math.min(1, Math.max(0, currentTime / safeDuration));

  const ratioFromClientX = (clientX: number): number => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Forma de onda interativa"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeDuration)}
      aria-valuenow={Math.round(currentTime)}
      onClick={(e) => {
        const r = ratioFromClientX(e.clientX);
        onSeek(r * safeDuration);
      }}
      onMouseMove={(e) => setHoverRatio(ratioFromClientX(e.clientX))}
      onMouseLeave={() => setHoverRatio(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          onSeek(Math.min(safeDuration, currentTime + 5));
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          onSeek(Math.max(0, currentTime - 5));
        }
      }}
      style={{ height }}
      className="group relative flex w-full cursor-pointer select-none items-end gap-[2px]"
    >
      {hoverRatio !== null && (
        <span
          className="pointer-events-none absolute -top-6 z-10 -translate-x-1/2 rounded bg-[#111113] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white ring-1 ring-white/15"
          style={{ left: `${hoverRatio * 100}%` }}
        >
          {formatDuration(hoverRatio * safeDuration)}
        </span>
      )}

      {bars.map((amp, idx) => {
        const barPos = (idx + 0.5) / bars.length;
        const isPlayed = barPos <= progressRatio;
        const isHovered = hoverRatio !== null && barPos <= hoverRatio;

        return (
          <span
            key={idx}
            className="flex-1 rounded-[1px] transition-colors duration-100"
            style={{
              height: `${Math.round(amp * 100)}%`,
              backgroundColor: isPlayed
                ? accentColor
                : isHovered
                  ? "rgba(255,255,255,0.48)"
                  : "rgba(255,255,255,0.18)",
            }}
          />
        );
      })}
    </div>
  );
}
