"use client";

import { useEffect, useRef, useState } from "react";
import { webAudioEngine } from "@/lib/audio/webAudioEngine";
import { usePlayerStore } from "@/store/usePlayerStore";

export interface FlStudioMiniScopeProps {
  width?: number;
  height?: number;
  className?: string;
}

/**
 * Compact FL Studio toolbar-inspired live Oscilloscope / LED Spectrum monitor.
 * Always visible inside the GlobalPlayer dock bar; click to toggle between
 * Wave Candy Oscilloscope and LED Spectrum bars.
 */
export function FlStudioMiniScope({
  width = 128,
  height = 36,
  className = "",
}: FlStudioMiniScopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const barPeaksRef = useRef<Float32Array>(new Float32Array(20));
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [mode, setMode] = useState<"scope" | "spectrum">("scope");
  const [isTabHidden, setIsTabHidden] = useState(false);

  useEffect(() => {
    const onVisibility = () => setIsTabHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId: number | null = null;

    const draw = (timestampMs: number) => {
      const elapsedSec = timestampMs / 1000;

      // FL Studio dark recessed LCD background
      ctx.fillStyle = "#090C10";
      ctx.fillRect(0, 0, width, height);

      // Subtle center reference line
      ctx.strokeStyle = "rgba(141, 245, 66, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();

      if (mode === "scope") {
        const { points } = webAudioEngine.sampleTriggeredWaveform(
          isPlaying,
          elapsedSec,
          96
        );
        const midY = height / 2;
        const amp = height * 0.42;

        ctx.beginPath();
        for (let i = 0; i < points.length; i++) {
          const x = (i / (points.length - 1)) * width;
          const y = midY - (points[i] ?? 0) * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = isPlaying ? "#9EFF3D" : "rgba(158, 255, 61, 0.3)";
        ctx.lineWidth = 1.6;
        ctx.shadowBlur = isPlaying ? 6 : 0;
        ctx.shadowColor = "#8DF542";
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else {
        const { bins } = webAudioEngine.sampleFrequency(isPlaying, elapsedSec);
        const count = 20;
        const gap = 1.5;
        const padX = 4;
        const barW = Math.max(2, (width - padX * 2 - gap * (count - 1)) / count);
        const maxH = height - 6;
        const baseY = height - 3;
        const peaks = barPeaksRef.current;

        const grad = ctx.createLinearGradient(0, baseY, 0, 3);
        grad.addColorStop(0, "#10B981");
        grad.addColorStop(0.6, "#9EFF3D");
        grad.addColorStop(0.85, "#FF9F0A");
        grad.addColorStop(1, "#FF3B30");

        for (let i = 0; i < count; i++) {
          const binIdx = Math.min(
            bins.length - 1,
            Math.max(1, Math.floor(Math.pow(i / count, 1.9) * (bins.length * 0.65)))
          );
          const val = isPlaying ? (bins[binIdx] ?? 0) / 255 : 0.05;
          const targetH = Math.max(2, val * maxH);
          const prev = peaks[i] ?? 2;
          const next = targetH > prev ? targetH : Math.max(2, prev - 1.4);
          peaks[i] = next;

          const x = padX + i * (barW + gap);
          ctx.fillStyle = grad;
          ctx.fillRect(x, baseY - next, barW, next);
        }
      }

      if (isPlaying && !isTabHidden) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    if (isPlaying && !isTabHidden) {
      rafId = window.requestAnimationFrame(draw);
    } else {
      draw(performance.now());
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, isTabHidden, mode, width, height]);

  return (
    <button
      type="button"
      onClick={() => setMode((m) => (m === "scope" ? "spectrum" : "scope"))}
      title={
        mode === "scope"
          ? "Osciloscópio FL ao vivo — clique para alternar para Espectro LED"
          : "Espectro LED FL ao vivo — clique para alternar para Osciloscópio"
      }
      aria-label="Alternar visualizador compacto entre osciloscópio e espectro"
      className={[
        "group relative shrink-0 overflow-hidden rounded-md border border-white/15 bg-[#090C10] shadow-inner transition hover:border-[#8DF542]/50",
        className,
      ].join(" ")}
      style={{ width, height }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        style={{ width, height }}
      />
      <span className="pointer-events-none absolute right-1 top-0.5 font-mono text-[8px] uppercase tracking-wider text-[#9EFF3D]/70 opacity-0 transition group-hover:opacity-100">
        {mode === "scope" ? "OSC" : "FFT"}
      </span>
    </button>
  );
}
