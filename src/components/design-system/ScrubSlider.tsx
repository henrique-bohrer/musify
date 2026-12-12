"use client";

import { useCallback, useRef, useState } from "react";
import { formatDuration } from "@/lib/security/sanitize";

export interface ScrubSliderProps {
  value: number;
  max: number;
  onChange: (nextValue: number) => void;
  onCommit?: (nextValue: number) => void;
  ariaLabel: string;
  showTimePreview?: boolean;
  step?: number;
  className?: string;
}

export function ScrubSlider({
  value,
  max,
  onChange,
  onCommit,
  ariaLabel,
  showTimePreview = false,
  step = 1,
  className = "",
}: ScrubSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [hoverPercent, setHoverPercent] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const safeMax = max > 0 ? max : 1;
  const clampedValue = Math.min(Math.max(value, 0), safeMax);
  const progressPercent = (clampedValue / safeMax) * 100;

  const computeValueFromClientX = useCallback(
    (clientX: number): number => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return clampedValue;
      const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      return ratio * safeMax;
    },
    [clampedValue, safeMax]
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    const next = computeValueFromClientX(event.clientX);
    onChange(next);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      const pct = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
      setHoverPercent(pct);
    }
    if (isDragging) {
      const next = computeValueFromClientX(event.clientX);
      onChange(next);
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    const next = computeValueFromClientX(event.clientX);
    onChange(next);
    onCommit?.(next);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = Math.min(safeMax, clampedValue + step);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = Math.max(0, clampedValue - step);
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = safeMax;
    }
    if (next !== null) {
      event.preventDefault();
      onChange(next);
      onCommit?.(next);
    }
  };

  const hoverTime = hoverPercent !== null ? hoverPercent * safeMax : null;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      aria-valuenow={Math.round(clampedValue)}
      aria-valuetext={showTimePreview ? formatDuration(clampedValue) : `${Math.round(progressPercent)}%`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => setHoverPercent(null)}
      onKeyDown={handleKeyDown}
      className={[
        "group relative flex h-5 w-full cursor-pointer touch-none select-none items-center",
        className,
      ].join(" ")}
    >
      {/* Hover preview tooltip */}
      {showTimePreview && hoverPercent !== null && hoverTime !== null && (
        <div
          className="pointer-events-none absolute -top-8 -translate-x-1/2 rounded-md border border-white/15 bg-[#12151E]/95 px-2 py-0.5 font-mono text-[11px] tabular-nums text-white shadow-lg"
          style={{ left: `${hoverPercent * 100}%` }}
        >
          {formatDuration(hoverTime)}
        </div>
      )}

      {/* Rail */}
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/14 transition-[height] duration-150 group-hover:h-2">
        {/* Hover ghost preview */}
        {hoverPercent !== null && (
          <div
            className="absolute inset-y-0 left-0 bg-white/15"
            style={{ width: `${hoverPercent * 100}%` }}
          />
        )}
        {/* Active progress */}
        <div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            width: `${progressPercent}%`,
            background: "linear-gradient(90deg, var(--ambient-primary), #ffffff)",
          }}
        />
      </div>

      {/* Tactile thumb */}
      <div
        className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_12px_var(--ambient-primary)] transition-transform duration-150 group-hover:scale-110"
        style={{
          left: `${progressPercent}%`,
          opacity: isDragging ? 1 : undefined,
        }}
      />
    </div>
  );
}
