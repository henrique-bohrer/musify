"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, BarChart3, CircleDot } from "lucide-react";
import { getSharedAudioElement } from "@/components/player/GlobalPlayer";
import { webAudioEngine } from "@/lib/audio/webAudioEngine";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { safeHexColor } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { VisualizerMode } from "@/types/media";

export interface AudioVisualizerProps {
  primaryColor: string;
  secondaryColor: string;
  coverUrl: string;
  trackTitle: string;
  height?: number;
  showModeSwitcher?: boolean;
  className?: string;
}

const MODE_OPTIONS: {
  id: VisualizerMode;
  label: string;
  icon: typeof Activity;
}[] = [
  { id: "wave", label: "Ondas Fluidas", icon: Activity },
  { id: "bars", label: "Espectro", icon: BarChart3 },
  { id: "orb", label: "Pulso Radial", icon: CircleDot },
];

export function AudioVisualizer({
  primaryColor,
  secondaryColor,
  coverUrl,
  trackTitle,
  height = 220,
  showModeSwitcher = true,
  className = "",
}: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const peaksRef = useRef<Float32Array>(new Float32Array(48));

  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const visualizerMode = usePlayerStore((s) => s.visualizerMode);
  const setVisualizerMode = usePlayerStore((s) => s.setVisualizerMode);

  const [isTabHidden, setIsTabHidden] = useState(false);
  const [isFallbackMode, setIsFallbackMode] = useState(false);

  const safePrimary = safeHexColor(primaryColor, "#E8A85A");
  const safeSecondary = safeHexColor(secondaryColor, "#5C7CFA");
  const safeCover = resolvePlayableClientUrl(coverUrl);

  // Track tab visibility to pause rAF loop and save CPU/battery
  useEffect(() => {
    const onVisibility = () => setIsTabHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Ensure Web Audio connection & resume on play
  useEffect(() => {
    if (!isPlaying) return;
    const el = getSharedAudioElement();
    if (el) {
      webAudioEngine.connectElement(el);
    }
    void webAudioEngine.resume();
  }, [isPlaying]);

  // Main Canvas 2D rendering loop (runs ONLY while playing and tab is visible)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId: number | null = null;
    let width = container.clientWidth || 480;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = container.clientWidth || 480;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    const drawFrame = (timestampMs: number) => {
      const elapsedSec = timestampMs / 1000;
      ctx.clearRect(0, 0, width, height);

      const bands = webAudioEngine.getBands(isPlaying, elapsedSec);
      if (bands.isFallback !== isFallbackMode) {
        setIsFallbackMode(bands.isFallback);
      }

      if (visualizerMode === "wave") {
        // MODE 1: Organic Wave (multi-layered smooth waveform)
        const { samples } = webAudioEngine.sampleTimeDomain(isPlaying, elapsedSec);
        const centerY = height / 2;

        const layers = [
          { ampScale: 1.0, phase: 0, alpha: 0.95, lineWidth: 2.6, color: safePrimary },
          { ampScale: 0.72, phase: 0.9, alpha: 0.55, lineWidth: 2.0, color: safeSecondary },
          { ampScale: 0.45, phase: 1.8, alpha: 0.3, lineWidth: 1.5, color: "#FFFFFF" },
        ];

        for (const layer of layers) {
          ctx.beginPath();
          const stepCount = 64;
          for (let i = 0; i <= stepCount; i++) {
            const t = i / stepCount;
            const x = t * width;
            const sampleIdx = Math.min(
              samples.length - 1,
              Math.floor(t * (samples.length - 1))
            );
            const rawNorm = ((samples[sampleIdx] ?? 128) - 128) / 128;
            // Taper edges gently toward zero
            const windowEnvelope = Math.sin(t * Math.PI);
            const idleBreathe = isPlaying
              ? Math.sin(t * Math.PI * 3 + elapsedSec * 2.4 + layer.phase) *
                (8 + bands.bass * 26)
              : Math.sin(t * Math.PI * 2 + layer.phase) * 3;
            const y =
              centerY +
              (rawNorm * (height * 0.34) + idleBreathe) *
                layer.ampScale *
                windowEnvelope;

            if (i === 0) {
              ctx.moveTo(x, y);
            } else {
              const prevX = ((i - 1) / stepCount) * width;
              const midX = (prevX + x) / 2;
              ctx.quadraticCurveTo(prevX, y, midX, y);
            }
          }
          ctx.strokeStyle = layer.color;
          ctx.globalAlpha = layer.alpha;
          ctx.lineWidth = layer.lineWidth;
          ctx.shadowBlur = isPlaying ? 16 : 4;
          ctx.shadowColor = layer.color;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
      } else if (visualizerMode === "bars") {
        // MODE 2: Minimalist Spectrum Bars with smooth peak decay
        const { bins } = webAudioEngine.sampleFrequency(isPlaying, elapsedSec);
        const barCount = Math.min(44, Math.max(24, Math.floor(width / 14)));
        const gap = 5;
        const barWidth = Math.max(3, (width - gap * (barCount - 1) - 24) / barCount);
        const startX = (width - (barCount * barWidth + (barCount - 1) * gap)) / 2;
        const maxBarH = height - 28;
        const baseY = height - 14;
        const peaks = peaksRef.current;

        const grad = ctx.createLinearGradient(0, baseY, 0, baseY - maxBarH);
        grad.addColorStop(0, safeSecondary);
        grad.addColorStop(0.65, safePrimary);
        grad.addColorStop(1, "#FFFFFF");

        for (let i = 0; i < barCount; i++) {
          // Logarithmic bin mapping so bass/mid/treble are evenly represented
          const binIdx = Math.min(
            bins.length - 1,
            Math.floor(Math.pow(i / barCount, 1.35) * (bins.length * 0.82))
          );
          const value = isPlaying ? (bins[binIdx] ?? 0) / 255 : 0.04;
          const targetH = Math.max(4, value * maxBarH);

          // Smooth peak decay
          const prev = peaks[i] ?? 4;
          const smoothed =
            targetH > prev ? prev + (targetH - prev) * 0.45 : Math.max(4, prev - 1.6);
          peaks[i] = smoothed;

          const x = startX + i * (barWidth + gap);
          const y = baseY - smoothed;

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, smoothed, [barWidth / 2, barWidth / 2, 2, 2]);
          ctx.fill();
        }
      } else {
        // MODE 3: Radial Pulse (Ambient Orb around cover art)
        const { bins } = webAudioEngine.sampleFrequency(isPlaying, elapsedSec);
        const cx = width / 2;
        const cy = height / 2;
        const baseRadius = Math.min(width, height) * 0.28;
        const bassBoost = isPlaying ? bands.bass * 22 : 0;

        // Ambient glow halo
        const halo = ctx.createRadialGradient(
          cx,
          cy,
          baseRadius * 0.6,
          cx,
          cy,
          baseRadius * 1.9 + bassBoost
        );
        halo.addColorStop(0, `${safePrimary}55`);
        halo.addColorStop(0.55, `${safeSecondary}26`);
        halo.addColorStop(1, "rgba(11,13,18,0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * 1.9 + bassBoost, 0, Math.PI * 2);
        ctx.fill();

        // Outer radial frequency ring
        const spokes = 60;
        for (let i = 0; i < spokes; i++) {
          const angle = (i / spokes) * Math.PI * 2 - Math.PI / 2 + elapsedSec * 0.15;
          const binIdx = Math.floor((i / spokes) * (bins.length * 0.65));
          const mag = isPlaying ? (bins[binIdx] ?? 0) / 255 : 0.06;
          const innerR = baseRadius + 8 + bassBoost * 0.35;
          const outerR = innerR + 6 + mag * 34;

          const x1 = cx + Math.cos(angle) * innerR;
          const y1 = cy + Math.sin(angle) * innerR;
          const x2 = cx + Math.cos(angle) * outerR;
          const y2 = cy + Math.sin(angle) * outerR;

          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = i % 2 === 0 ? safePrimary : safeSecondary;
          ctx.globalAlpha = 0.4 + mag * 0.6;
          ctx.lineWidth = 2.4;
          ctx.lineCap = "round";
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      if (isPlaying && !isTabHidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    // Draw initial frame (idle or active)
    if (isPlaying && !isTabHidden) {
      rafId = window.requestAnimationFrame(drawFrame);
    } else {
      drawFrame(performance.now());
    }

    return () => {
      observer.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    isPlaying,
    isTabHidden,
    visualizerMode,
    safePrimary,
    safeSecondary,
    height,
    isFallbackMode,
  ]);

  return (
    <div
      className={[
        "relative overflow-hidden rounded-2xl border border-white/10 bg-[#0E1119]/70 p-4",
        className,
      ].join(" ")}
    >
      {showModeSwitcher && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={[
                "h-2 w-2 rounded-full",
                isPlaying ? "animate-pulse bg-emerald-400" : "bg-[#697288]",
              ].join(" ")}
            />
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#9CA4B8]">
              Visualizador{" "}
              {isPlaying
                ? isFallbackMode
                  ? "· Modo Harmônico"
                  : "· Web Audio Live"
                : "· Em pausa (economia de CPU)"}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Modo do visualizador de áudio"
            className="flex items-center gap-1 rounded-full border border-white/10 bg-black/30 p-1"
          >
            {MODE_OPTIONS.map(({ id, label, icon: Icon }) => {
              const active = visualizerMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setVisualizerMode(id)}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                    active
                      ? "bg-white text-[#0B0D12]"
                      : "text-[#9CA4B8] hover:text-white",
                  ].join(" ")}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div ref={containerRef} className="relative w-full" style={{ height }}>
        <canvas
          ref={canvasRef}
          aria-label={`Visualizador de frequência para ${trackTitle}`}
          className="block h-full w-full"
        />

        {/* Centered cover artwork inside Ambient Orb mode */}
        {visualizerMode === "orb" && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className="overflow-hidden rounded-full ring-2 ring-white/25 shadow-2xl transition-transform duration-300"
              style={{
                width: Math.round(height * 0.48),
                height: Math.round(height * 0.48),
                transform: isPlaying ? "scale(1.03)" : "scale(0.98)",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={safeCover}
                alt={trackTitle}
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
