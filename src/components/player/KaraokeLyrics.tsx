"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowDownToLine, Minus, Plus, RotateCcw, Sparkles } from "lucide-react";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from "@/components/liquid-glass";
import { getSharedAudioElement } from "@/components/player/GlobalPlayer";
import { computeKaraokeWords } from "@/lib/media/lrcParser";
import { formatDuration, safeHexColor } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { LyricLine, LyricWord } from "@/types/media";

export interface KaraokeLyricsProps {
  lines: LyricLine[];
  durationSeconds: number;
  accentColor?: string;
  isSpotifyTrack?: boolean;
  variant: "stage" | "drawer";
  sourceAttribution?: string;
}

interface ComputedLine {
  line: LyricLine;
  words: LyricWord[];
  lineEndMs: number;
  nextLineMs?: number;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * 60fps smooth playback clock for Karaoke sweep:
 * - Reads the live HTMLAudioElement directly when HTML5 audio is active (sub-ms accuracy, no 250ms stutter).
 * - Interpolates smoothly using performance.now() + playbackRate for Spotify SDK / Video playback.
 * - Stops the RAF loop completely when paused (zero idle CPU).
 */
function useSmoothPlaybackMs(isSpotifyTrack: boolean): number {
  const storeTimeSec = usePlayerStore((s) => s.currentTime);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const mediaMode = usePlayerStore((s) => s.mediaMode);
  const playbackRate = usePlayerStore((s) => s.playbackRate);

  const [liveMs, setLiveMs] = useState<number>(() => storeTimeSec * 1000);
  const anchorRef = useRef<{ storeMs: number; perfMs: number }>({
    storeMs: storeTimeSec * 1000,
    perfMs: 0,
  });

  useEffect(() => {
    const ms = storeTimeSec * 1000;
    anchorRef.current = {
      storeMs: ms,
      perfMs: typeof performance !== "undefined" ? performance.now() : 0,
    };
    if (!isPlaying) {
      const id = window.requestAnimationFrame(() => setLiveMs(ms));
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [storeTimeSec, isPlaying]);

  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    const tick = () => {
      const audio = getSharedAudioElement();
      if (
        !isSpotifyTrack &&
        mediaMode === "audio" &&
        audio &&
        !audio.paused &&
        Number.isFinite(audio.currentTime)
      ) {
        setLiveMs(audio.currentTime * 1000);
      } else {
        const elapsed =
          (performance.now() - anchorRef.current.perfMs) * playbackRate;
        setLiveMs(anchorRef.current.storeMs + Math.max(0, elapsed));
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, isSpotifyTrack, mediaMode, playbackRate]);

  return isPlaying ? liveMs : storeTimeSec * 1000;
}

function InterludeDots({
  progress,
  accentColor,
  compact,
}: {
  progress: number;
  accentColor: string;
  compact: boolean;
}) {
  const clamped = clamp01(progress);
  return (
    <motion.div
      initial={{ opacity: 0, y: 6, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.92 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      aria-hidden="true"
      className={[
        "flex items-center gap-2 px-3",
        compact ? "py-1.5" : "py-2.5",
      ].join(" ")}
    >
      {[0, 1, 2].map((dotIdx) => {
        const segStart = dotIdx / 3;
        const segEnd = (dotIdx + 1) / 3;
        const fill = clamp01((clamped - segStart) / (segEnd - segStart));
        const activeScale = 0.85 + fill * 0.38;
        return (
          <span
            key={dotIdx}
            className={[
              "rounded-full transition-transform duration-150",
              compact ? "h-2 w-2" : "h-2.5 w-2.5",
            ].join(" ")}
            style={{
              transform: `scale(${activeScale.toFixed(3)})`,
              backgroundColor:
                fill > 0.05
                  ? `color-mix(in srgb, #ffffff ${Math.round(45 + fill * 55)}%, ${accentColor})`
                  : "rgba(255, 255, 255, 0.24)",
              boxShadow:
                fill > 0.3
                  ? `0 0 ${Math.round(8 + fill * 10)}px ${accentColor}88`
                  : "none",
              opacity: 0.35 + fill * 0.65,
            }}
          />
        );
      })}
    </motion.div>
  );
}

export function KaraokeLyrics({
  lines,
  durationSeconds,
  accentColor = "#FA2D48",
  isSpotifyTrack = false,
  variant,
  sourceAttribution,
}: KaraokeLyricsProps) {
  const reducedMotion = useReducedMotion();
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);

  const safeAccent = safeHexColor(accentColor, "#FA2D48");
  const rawPlaybackMs = useSmoothPlaybackMs(isSpotifyTrack);

  const [karaokeEnabled, setKaraokeEnabled] = useState(true);
  const [syncOffsetMs, setSyncOffsetMs] = useState(0);
  const [isUserBrowsing, setIsUserBrowsing] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const browseResetTimerRef = useRef<number | null>(null);
  const scrollAnimRef = useRef<number | null>(null);
  const lastCenteredIndexRef = useRef<number>(-2);

  const effectiveMs = Math.max(0, rawPlaybackMs + syncOffsetMs);
  const durationMs = Math.max(durationSeconds, 1) * 1000;

  // Precompute syllable-weighted or Enhanced-LRC word intervals once per track/lyrics change
  const computedLines = useMemo<ComputedLine[]>(() => {
    return lines.map((line, i) => {
      const nextLineMs = lines[i + 1]?.timeMs;
      const { words, lineEndMs } = computeKaraokeWords(line, nextLineMs, durationMs);
      return { line, words, lineEndMs, nextLineMs };
    });
  }, [lines, durationMs]);

  // Determine exact active verse index
  const activeIndex = useMemo(() => {
    if (computedLines.length === 0) return -1;
    if (effectiveMs < computedLines[0]!.line.timeMs) return -1;
    let found = 0;
    for (let i = 0; i < computedLines.length; i++) {
      if (effectiveMs >= computedLines[i]!.line.timeMs) {
        found = i;
      } else {
        break;
      }
    }
    return found;
  }, [computedLines, effectiveMs]);

  // Smooth spring-eased scroll to keep the active verse near the ideal 36% focal band
  const smoothScrollToIndex = useCallback(
    (index: number, instant = false) => {
      const container = scrollContainerRef.current;
      const targetEl = lineRefs.current[index];
      if (!container || !targetEl) return;

      const focalRatio = variant === "stage" ? 0.36 : 0.34;
      const targetTop =
        targetEl.offsetTop -
        container.clientHeight * focalRatio +
        targetEl.clientHeight / 2;
      const clampedTarget = Math.max(
        0,
        Math.min(targetTop, container.scrollHeight - container.clientHeight)
      );

      if (scrollAnimRef.current !== null) {
        window.cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }

      if (instant || reducedMotion) {
        container.scrollTop = clampedTarget;
        return;
      }

      const startTop = container.scrollTop;
      const delta = clampedTarget - startTop;
      if (Math.abs(delta) < 1.5) return;

      const durationAnim = Math.min(580, Math.max(300, Math.abs(delta) * 0.85));
      const startPerf = performance.now();

      const step = (now: number) => {
        const t = Math.min(1, (now - startPerf) / durationAnim);
        // Smooth Apple-like ease-out quintic curve
        const eased = 1 - Math.pow(1 - t, 4);
        container.scrollTop = startTop + delta * eased;
        if (t < 1) {
          scrollAnimRef.current = window.requestAnimationFrame(step);
        } else {
          scrollAnimRef.current = null;
        }
      };

      scrollAnimRef.current = window.requestAnimationFrame(step);
    },
    [reducedMotion, variant]
  );

  // Auto-follow active verse unless user is manually scrolling
  useEffect(() => {
    if (activeIndex < 0 || isUserBrowsing) return;
    if (lastCenteredIndexRef.current === activeIndex) return;
    const isInitial = lastCenteredIndexRef.current === -2;
    lastCenteredIndexRef.current = activeIndex;
    smoothScrollToIndex(activeIndex, isInitial);
  }, [activeIndex, isUserBrowsing, smoothScrollToIndex]);

  // Clean up timers & scroll animation on unmount
  useEffect(() => {
    return () => {
      if (browseResetTimerRef.current !== null) {
        window.clearTimeout(browseResetTimerRef.current);
      }
      if (scrollAnimRef.current !== null) {
        window.cancelAnimationFrame(scrollAnimRef.current);
      }
    };
  }, []);

  const markManualScroll = () => {
    if (scrollAnimRef.current !== null) {
      window.cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }
    setIsUserBrowsing(true);
    if (browseResetTimerRef.current !== null) {
      window.clearTimeout(browseResetTimerRef.current);
    }
    browseResetTimerRef.current = window.setTimeout(() => {
      setIsUserBrowsing(false);
    }, 5500);
  };

  const handleRecenter = () => {
    if (browseResetTimerRef.current !== null) {
      window.clearTimeout(browseResetTimerRef.current);
      browseResetTimerRef.current = null;
    }
    setIsUserBrowsing(false);
    if (activeIndex >= 0) {
      lastCenteredIndexRef.current = activeIndex;
      smoothScrollToIndex(activeIndex, false);
    }
  };

  const handleSeekMs = (timeMs: number) => {
    const adjustedSec = Math.max(0, (timeMs - syncOffsetMs) / 1000);
    requestSeek(adjustedSec);
    if (!isPlaying) setIsPlaying(true);
    setIsUserBrowsing(false);
  };

  const isStage = variant === "stage";
  const firstLineMs = computedLines[0]?.line.timeMs ?? 0;
  const showIntroInterlude =
    karaokeEnabled && firstLineMs > 1200 && effectiveMs < firstLineMs;
  const introProgress = firstLineMs > 0 ? clamp01(effectiveMs / firstLineMs) : 0;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Compact Karaoke & Sync Controls Header */}
      <div
        className={[
          "z-20 flex shrink-0 flex-wrap items-center justify-between gap-2",
          isStage ? "mb-2 px-2" : "mb-1.5",
        ].join(" ")}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setKaraokeEnabled((v) => !v)}
            className={[
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
              karaokeEnabled
                ? "border-white/20 bg-white/[0.12] text-white"
                : "border-white/10 bg-white/[0.04] text-white/60 hover:text-white",
            ].join(" ")}
            title="Alternar preenchimento palavra por palavra (Karaokê)"
          >
            <Sparkles
              className="h-3 w-3"
              style={{ color: karaokeEnabled ? safeAccent : undefined }}
            />
            <span>Karaokê</span>
          </button>

          {sourceAttribution && isStage && (
            <span className="hidden font-mono text-[10px] uppercase tracking-wider text-white/45 sm:inline">
              {sourceAttribution}
            </span>
          )}
        </div>

        {/* Fine-tune lyrics sync offset (stage view) */}
        {isStage && (
          <GlassButtonGroup
            size="sm"
            material="clear"
            tint={0.28}
            aria-label="Ajustar sincronização da letra"
          >
            <GlassButtonGroupItem
              aria-label="Adiantar letra 0,25 segundos"
              title="Letra adiantada (-0,25s)"
              onClick={() => setSyncOffsetMs((v) => Math.max(-3000, v - 250))}
              className="px-2"
            >
              <Minus />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label="Redefinir sincronização da letra"
              title="Clique para zerar ajuste"
              onClick={() => setSyncOffsetMs(0)}
              className="px-2 font-mono text-[11px] tabular-nums"
            >
              {syncOffsetMs === 0
                ? "Sync"
                : `${syncOffsetMs > 0 ? "+" : ""}${(syncOffsetMs / 1000).toFixed(2)}s`}
              {syncOffsetMs !== 0 && <RotateCcw className="h-2.5 w-2.5 opacity-70" />}
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              aria-label="Atrasar letra 0,25 segundos"
              title="Letra atrasada (+0,25s)"
              onClick={() => setSyncOffsetMs((v) => Math.min(3000, v + 250))}
              className="px-2"
            >
              <Plus />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        )}
      </div>

      {/* Masked Scrolling Lyrics Viewport */}
      <div
        ref={scrollContainerRef}
        onWheel={markManualScroll}
        onTouchStart={markManualScroll}
        style={{
          WebkitMaskImage: isStage
            ? "linear-gradient(to bottom, transparent 0%, black 11%, black 85%, transparent 100%)"
            : "linear-gradient(to bottom, transparent 0%, black 8%, black 90%, transparent 100%)",
          maskImage: isStage
            ? "linear-gradient(to bottom, transparent 0%, black 11%, black 85%, transparent 100%)"
            : "linear-gradient(to bottom, transparent 0%, black 8%, black 90%, transparent 100%)",
        }}
        className={[
          "no-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto",
          isStage ? "gap-3.5 px-2 py-24 pr-4" : "gap-1.5 py-10 pr-1",
        ].join(" ")}
      >
        {/* Intro countdown dots before the first verse */}
        <AnimatePresence>
          {showIntroInterlude && (
            <InterludeDots
              progress={introProgress}
              accentColor={safeAccent}
              compact={!isStage}
            />
          )}
        </AnimatePresence>

        {computedLines.map(({ line, words, lineEndMs, nextLineMs }, i) => {
          const isActive = i === activeIndex;
          const isPast = activeIndex >= 0 && i < activeIndex;
          const distance = activeIndex >= 0 ? Math.abs(i - activeIndex) : i + 1;

          // Depth-of-field opacity & blur cascade (clears while user is browsing)
          const targetOpacity = isActive
            ? 1
            : isUserBrowsing
              ? 0.72
              : isPast
                ? Math.max(0.22, 0.38 - distance * 0.06)
                : distance === 1
                  ? 0.6
                  : distance === 2
                    ? 0.42
                    : 0.28;

          const targetBlurPx =
            !isStage || isActive || isUserBrowsing || reducedMotion
              ? 0
              : distance === 1
                ? 0.35
                : distance === 2
                  ? 1.05
                  : 1.75;

          const lineProgress = isActive
            ? clamp01(
                (effectiveMs - line.timeMs) /
                  Math.max(1, lineEndMs - line.timeMs)
              )
            : isPast
              ? 1
              : 0;

          // Instrumental interlude dots between finished verse and distant next verse
          const interludeGapMs =
            nextLineMs !== undefined ? nextLineMs - lineEndMs : 0;
          const showBetweenInterlude =
            karaokeEnabled &&
            isActive &&
            nextLineMs !== undefined &&
            interludeGapMs > 2800 &&
            effectiveMs > lineEndMs &&
            effectiveMs < nextLineMs;
          const betweenProgress = showBetweenInterlude
            ? clamp01((effectiveMs - lineEndMs) / interludeGapMs)
            : 0;

          return (
            <div
              key={`${line.timeMs}-${i}`}
              ref={(el) => {
                lineRefs.current[i] = el;
              }}
              className="flex flex-col"
            >
              <motion.div
                role="button"
                tabIndex={0}
                onClick={() => handleSeekMs(line.timeMs)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSeekMs(line.timeMs);
                  }
                }}
                animate={{
                  scale: reducedMotion
                    ? 1
                    : isActive
                      ? isStage
                        ? 1.025
                        : 1.015
                      : isStage
                        ? 0.975
                        : 1,
                  y: reducedMotion ? 0 : isActive ? 0 : isPast ? -2 : 2,
                  opacity: targetOpacity,
                }}
                transition={{
                  type: "spring",
                  stiffness: 250,
                  damping: 28,
                  mass: 0.85,
                }}
                style={{
                  filter:
                    targetBlurPx > 0 ? `blur(${targetBlurPx}px)` : "blur(0px)",
                  transition: "filter 320ms ease",
                }}
                className={[
                  "group relative origin-left cursor-pointer rounded-2xl text-left font-display tracking-tight outline-none transition-colors hover:!opacity-100 hover:![filter:blur(0px)] focus-visible:ring-2 focus-visible:ring-white/40",
                  isStage
                    ? isActive
                      ? "px-3.5 py-2.5 text-2xl font-bold leading-[1.28] md:text-[34px] md:leading-[1.24]"
                      : "px-3.5 py-2 text-xl font-semibold leading-[1.3] text-white/90 hover:bg-white/[0.06] md:text-[29px] md:leading-[1.28]"
                    : isActive
                      ? "bg-white/[0.09] px-3 py-2.5 text-[15px] font-semibold leading-snug"
                      : "px-3 py-2 text-[13px] font-medium leading-snug text-white/85 hover:bg-white/[0.05]",
                ].join(" ")}
              >
                {/* Soft ambient active glow behind the active verse in stage mode */}
                {isActive && isStage && (
                  <motion.span
                    aria-hidden="true"
                    layoutId="karaoke-active-aura"
                    transition={{ type: "spring", stiffness: 260, damping: 30 }}
                    className="pointer-events-none absolute inset-0 -z-10 rounded-2xl"
                    style={{
                      background: `radial-gradient(ellipse 80% 100% at 18% 50%, ${safeAccent}22 0%, rgba(255,255,255,0.04) 55%, transparent 100%)`,
                    }}
                  />
                )}

                <div className="flex items-baseline justify-between gap-3">
                  {/* Word-by-word Karaoke rendering for the active line */}
                  {isActive && karaokeEnabled ? (
                    <span className="flex flex-wrap gap-x-[0.28em] gap-y-[0.06em]">
                      {words.map((word, wIdx) => {
                        const wordDur = Math.max(1, word.endMs - word.startMs);
                        const p = clamp01((effectiveMs - word.startMs) / wordDur);
                        const isSinging = p > 0 && p < 1;
                        const isSung = p >= 1;
                        const fillPct = Math.round(p * 1000) / 10;
                        const liftPx =
                          isSinging && !reducedMotion
                            ? -Math.sin(p * Math.PI) * (isStage ? 2.6 : 1.4)
                            : 0;

                        return (
                          <span
                            key={`${wIdx}-${word.startMs}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSeekMs(word.startMs);
                            }}
                            className="inline-block will-change-transform"
                            style={{
                              transform:
                                liftPx !== 0
                                  ? `translate3d(0, ${liftPx.toFixed(2)}px, 0)`
                                  : undefined,
                              backgroundImage: isSung
                                ? undefined
                                : isSinging
                                  ? `linear-gradient(90deg, #ffffff 0%, #ffffff ${fillPct}%, rgba(255,255,255,0.32) ${Math.min(100, fillPct + 14)}%, rgba(255,255,255,0.32) 100%)`
                                  : undefined,
                              WebkitBackgroundClip: isSinging ? "text" : undefined,
                              backgroundClip: isSinging ? "text" : undefined,
                              color: isSung
                                ? "#ffffff"
                                : isSinging
                                  ? "transparent"
                                  : "rgba(255, 255, 255, 0.34)",
                              filter: isSinging
                                ? `drop-shadow(0 0 ${isStage ? 14 : 8}px ${safeAccent}78)`
                                : isSung
                                  ? "drop-shadow(0 0 8px rgba(255,255,255,0.18))"
                                  : undefined,
                            }}
                          >
                            {word.text}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span className={isActive ? "text-white" : undefined}>
                      {line.text}
                    </span>
                  )}

                  {/* Timestamp reveal on hover */}
                  <span
                    className={[
                      "shrink-0 font-mono tabular-nums transition-opacity",
                      isStage
                        ? "text-[11px] text-white/45 opacity-0 group-hover:opacity-100"
                        : "text-[10px] text-[#71717A] opacity-0 group-hover:opacity-100",
                    ].join(" ")}
                  >
                    {formatDuration(line.timeMs / 1000)}
                  </span>
                </div>

                {/* Subtle Karaoke sweep hairline under the active verse */}
                {isActive && karaokeEnabled && (
                  <div
                    aria-hidden="true"
                    className={[
                      "overflow-hidden rounded-full bg-white/10",
                      isStage ? "mt-2.5 h-[2px] max-w-[260px]" : "mt-2 h-[2px] w-full",
                    ].join(" ")}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(lineProgress * 100).toFixed(1)}%`,
                        background: `linear-gradient(90deg, ${safeAccent}, #ffffff)`,
                      }}
                    />
                  </div>
                )}
              </motion.div>

              {/* Instrumental pause indicator between verses */}
              <AnimatePresence>
                {showBetweenInterlude && (
                  <InterludeDots
                    progress={betweenProgress}
                    accentColor={safeAccent}
                    compact={!isStage}
                  />
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Floating Liquid Glass button to snap back to the live Karaoke verse after manual scrolling */}
      <AnimatePresence>
        {isUserBrowsing && activeIndex >= 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.94 }}
            transition={{ duration: 0.2 }}
            className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center"
          >
            <div className="pointer-events-auto">
              <GlassButton
                size="sm"
                material="clear"
                tint={0.32}
                icon={<ArrowDownToLine />}
                iconPosition="start"
                onClick={handleRecenter}
              >
                Sincronizar verso
              </GlassButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
