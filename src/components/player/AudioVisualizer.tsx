"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, AudioWaveform, BarChart3, CircleDot } from "lucide-react";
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
  { id: "fl_studio", label: "FL Studio", icon: AudioWaveform },
  { id: "wave", label: "Ondas Fluidas", icon: Activity },
  { id: "bars", label: "Espectro", icon: BarChart3 },
  { id: "orb", label: "Pulso Radial", icon: CircleDot },
];

const FL_FREQ_LABELS = [
  { label: "60Hz", pos: 0.08 },
  { label: "250Hz", pos: 0.28 },
  { label: "1kHz", pos: 0.52 },
  { label: "4kHz", pos: 0.74 },
  { label: "12kHz", pos: 0.92 },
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
  const peaksRef = useRef<Float32Array>(new Float32Array(72));
  const peakCapsRef = useRef<Float32Array>(new Float32Array(72));
  const peakCapHoldRef = useRef<Float32Array>(new Float32Array(72));
  const vuPeaksRef = useRef<{ l: number; r: number; holdL: number; holdR: number }>({
    l: 0,
    r: 0,
    holdL: 0,
    holdR: 0,
  });
  const fallbackRef = useRef<boolean>(false);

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
      if (bands.isFallback !== fallbackRef.current) {
        fallbackRef.current = bands.isFallback;
        setIsFallbackMode(bands.isFallback);
      }

      if (visualizerMode === "fl_studio") {
        // MODE 0: FL Studio Wave Candy + Parametric EQ 2 Spectrum + Stereo dB Peak Meter
        const showVuMeter = width >= 300;
        const meterAreaW = showVuMeter ? 46 : 0;
        const plotLeft = 6;
        const plotTop = 8;
        const plotRight = width - meterAreaW - 8;
        const plotBottom = height - 18;
        const plotW = Math.max(80, plotRight - plotLeft);
        const plotH = Math.max(48, plotBottom - plotTop);

        // Recessed DAW dark screen backdrop
        const bgGrad = ctx.createLinearGradient(0, plotTop, 0, plotBottom);
        bgGrad.addColorStop(0, "#0A0D12");
        bgGrad.addColorStop(1, "#10161F");
        ctx.fillStyle = bgGrad;
        ctx.beginPath();
        ctx.roundRect(plotLeft, plotTop, plotW, plotH, 6);
        ctx.fill();

        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Technical DAW horizontal dB grid lines
        const dbLines = [
          { yFrac: 0.16, label: "-6" },
          { yFrac: 0.42, label: "-12" },
          { yFrac: 0.68, label: "-24" },
          { yFrac: 0.5, label: "" }, // Center oscilloscope axis
        ];
        ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        for (const row of dbLines) {
          const y = plotTop + row.yFrac * plotH;
          ctx.beginPath();
          ctx.moveTo(plotLeft + 1, y);
          ctx.lineTo(plotRight - 1, y);
          ctx.strokeStyle =
            row.label === "" ? "rgba(163,255,18,0.16)" : "rgba(255,255,255,0.05)";
          ctx.lineWidth = 1;
          ctx.stroke();
          if (row.label) {
            ctx.fillStyle = "rgba(156,164,184,0.45)";
            ctx.fillText(row.label, plotLeft + 5, y - 2);
          }
        }

        // Frequency markers along the bottom axis
        ctx.fillStyle = "rgba(156,164,184,0.58)";
        ctx.textAlign = "center";
        for (const f of FL_FREQ_LABELS) {
          const x = plotLeft + f.pos * plotW;
          ctx.beginPath();
          ctx.moveTo(x, plotTop + 1);
          ctx.lineTo(x, plotBottom - 1);
          ctx.strokeStyle = "rgba(255,255,255,0.035)";
          ctx.stroke();
          ctx.fillText(f.label, x, height - 4);
        }

        // Logarithmic LED Spectrum Analyzer (FL Studio classic green -> lime -> orange -> red)
        const { bins } = webAudioEngine.sampleFrequency(isPlaying, elapsedSec);
        const barCount = Math.min(64, Math.max(24, Math.floor(plotW / 8)));
        const gap = 2;
        const innerPad = 6;
        const usableW = plotW - innerPad * 2;
        const barW = Math.max(2, (usableW - gap * (barCount - 1)) / barCount);
        const startX = plotLeft + innerPad;
        const maxBarH = plotH - 8;
        const baseY = plotBottom - 2;

        const barGrad = ctx.createLinearGradient(0, baseY, 0, plotTop + 4);
        barGrad.addColorStop(0, "rgba(16, 185, 129, 0.72)");
        barGrad.addColorStop(0.55, "rgba(132, 245, 58, 0.78)");
        barGrad.addColorStop(0.82, "rgba(255, 149, 0, 0.88)");
        barGrad.addColorStop(1, "rgba(255, 59, 48, 0.95)");

        const peaks = peaksRef.current;
        const caps = peakCapsRef.current;
        const capHolds = peakCapHoldRef.current;

        for (let i = 0; i < barCount; i++) {
          // Logarithmic bin range mapping (~20Hz -> ~16kHz)
          const t0 = i / barCount;
          const t1 = (i + 1) / barCount;
          const startBin = Math.max(1, Math.floor(Math.pow(t0, 2.05) * (bins.length * 0.72)));
          const endBin = Math.max(
            startBin + 1,
            Math.min(bins.length, Math.floor(Math.pow(t1, 2.05) * (bins.length * 0.72)))
          );

          let maxVal = 0;
          for (let b = startBin; b < endBin; b++) {
            const v = bins[b] ?? 0;
            if (v > maxVal) maxVal = v;
          }

          const norm = isPlaying ? maxVal / 255 : 0.025;
          const targetH = Math.max(2, norm * maxBarH);

          const prevH = peaks[i] ?? 2;
          const smoothedH =
            targetH > prevH
              ? prevH + (targetH - prevH) * 0.58
              : Math.max(2, prevH - Math.max(1.8, (prevH - targetH) * 0.16));
          peaks[i] = smoothedH;

          // Peak Hold cap physics (FL Studio Parametric EQ / Wave Candy)
          const prevCap = caps[i] ?? 2;
          if (smoothedH >= prevCap) {
            caps[i] = smoothedH;
            capHolds[i] = 14; // hold frames at top
          } else if ((capHolds[i] ?? 0) > 0) {
            capHolds[i] = (capHolds[i] ?? 0) - 1;
          } else {
            caps[i] = Math.max(smoothedH, prevCap - 1.35);
          }

          const x = startX + i * (barW + gap);
          const y = baseY - smoothedH;

          ctx.fillStyle = barGrad;
          ctx.fillRect(x, y, barW, smoothedH);

          // Subtle horizontal LED segment cutouts
          ctx.fillStyle = "rgba(10, 13, 18, 0.38)";
          for (let sy = baseY - 4; sy > y; sy -= 5) {
            ctx.fillRect(x, sy, barW, 1.2);
          }

          // Bright peak-hold cap
          const capY = baseY - (caps[i] ?? smoothedH) - 2;
          const capRatio = (caps[i] ?? 0) / maxBarH;
          ctx.fillStyle =
            capRatio > 0.85 ? "#FF453A" : capRatio > 0.62 ? "#FF9F0A" : "#C8FF6B";
          ctx.fillRect(x, Math.max(plotTop + 2, capY), barW, 2);
        }

        // Zero-crossing stabilized Wave Candy Oscilloscope overlaid cleanly
        const { points } = webAudioEngine.sampleTriggeredWaveform(
          isPlaying,
          elapsedSec,
          Math.min(256, Math.max(128, Math.floor(plotW / 2)))
        );
        const centerY = plotTop + plotH * 0.5;
        const ampScale = plotH * 0.42;

        // Soft glow fill under oscilloscope trace
        ctx.save();
        ctx.beginPath();
        ctx.rect(plotLeft + 1, plotTop + 1, plotW - 2, plotH - 2);
        ctx.clip();

        ctx.beginPath();
        for (let i = 0; i < points.length; i++) {
          const x = plotLeft + (i / (points.length - 1)) * plotW;
          const sample = points[i] ?? 0;
          const y = centerY - sample * ampScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        // Crisp neon FL Studio Wave Candy trace
        ctx.strokeStyle = isPlaying ? "#B6FF3B" : "rgba(182, 255, 59, 0.32)";
        ctx.lineWidth = 2;
        ctx.shadowBlur = isPlaying ? 10 : 0;
        ctx.shadowColor = "#8DF542";
        ctx.stroke();

        // Highlight inner core line for razor-sharp oscilloscope readability
        ctx.strokeStyle = isPlaying ? "rgba(255, 255, 255, 0.85)" : "rgba(255,255,255,0.2)";
        ctx.lineWidth = 0.9;
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();

        // Stereo Peak Meter (FL Studio Mixer L/R VU strip on the right)
        if (showVuMeter) {
          const vuX = plotRight + 10;
          const vuW = meterAreaW - 8;
          const channelW = Math.floor((vuW - 5) / 2);
          const vu = vuPeaksRef.current;

          const targetL = isPlaying ? bands.rmsL : 0;
          const targetR = isPlaying ? bands.rmsR : 0;
          vu.l = targetL > vu.l ? targetL : Math.max(0, vu.l - 0.035);
          vu.r = targetR > vu.r ? targetR : Math.max(0, vu.r - 0.035);
          vu.holdL = Math.max(vu.l, Math.max(0, vu.holdL - 0.008));
          vu.holdR = Math.max(vu.r, Math.max(0, vu.holdR - 0.008));

          // Meter background housing
          ctx.fillStyle = "#0A0D12";
          ctx.beginPath();
          ctx.roundRect(vuX - 2, plotTop, vuW + 4, plotH, 5);
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.08)";
          ctx.stroke();

          const vuGrad = ctx.createLinearGradient(0, plotBottom - 2, 0, plotTop + 2);
          vuGrad.addColorStop(0, "#10B981");
          vuGrad.addColorStop(0.65, "#8DF542");
          vuGrad.addColorStop(0.84, "#FF9F0A");
          vuGrad.addColorStop(1, "#FF3B30");

          const drawChannel = (cx: number, level: number, hold: number) => {
            const innerH = plotH - 6;
            const fillH = Math.max(0, Math.min(innerH, level * innerH));
            const topY = plotBottom - 3 - fillH;
            ctx.fillStyle = "rgba(255,255,255,0.05)";
            ctx.fillRect(cx, plotTop + 3, channelW, innerH);
            if (fillH > 0) {
              ctx.fillStyle = vuGrad;
              ctx.fillRect(cx, topY, channelW, fillH);
            }
            // Hold peak line
            if (hold > 0.02) {
              const holdY = plotBottom - 3 - Math.min(innerH, hold * innerH);
              ctx.fillStyle = hold > 0.85 ? "#FF3B30" : "#FFFFFF";
              ctx.fillRect(cx, holdY, channelW, 2);
            }
          };

          drawChannel(vuX + 1, vu.l, vu.holdL);
          drawChannel(vuX + channelW + 4, vu.r, vu.holdR);

          // Live dB label below VU meter
          ctx.fillStyle =
            bands.peakDb > -3 ? "#FF453A" : "rgba(182, 255, 59, 0.85)";
          ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          const dbText = isPlaying ? `${Math.round(bands.peakDb)}dB` : "-∞dB";
          ctx.fillText(dbText, vuX + vuW / 2, height - 4);
        }
      } else if (visualizerMode === "wave") {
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
          const stepCount = 96;
          let prevX = 0;
          let prevY = centerY;
          for (let i = 0; i <= stepCount; i++) {
            const t = i / stepCount;
            const x = t * width;
            const sampleIdx = Math.min(
              samples.length - 1,
              Math.floor(t * (samples.length - 1))
            );
            const rawNorm = ((samples[sampleIdx] ?? 128) - 128) / 128;
            const windowEnvelope = Math.sin(t * Math.PI);
            const idleBreathe = isPlaying
              ? Math.sin(t * Math.PI * 3 + elapsedSec * 2.4 + layer.phase) *
                (6 + bands.bass * 22)
              : Math.sin(t * Math.PI * 2 + layer.phase) * 3;
            const y =
              centerY +
              (rawNorm * (height * 0.38) + idleBreathe) *
                layer.ampScale *
                windowEnvelope;

            if (i === 0) {
              ctx.moveTo(x, y);
            } else {
              const midX = (prevX + x) / 2;
              const midY = (prevY + y) / 2;
              ctx.quadraticCurveTo(prevX, prevY, midX, midY);
            }
            prevX = x;
            prevY = y;
          }
          ctx.lineTo(prevX, prevY);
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
        const barCount = Math.min(48, Math.max(24, Math.floor(width / 12)));
        const gap = 4;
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
          const binIdx = Math.min(
            bins.length - 1,
            Math.floor(Math.pow(i / barCount, 1.85) * (bins.length * 0.72))
          );
          const value = isPlaying ? (bins[binIdx] ?? 0) / 255 : 0.04;
          const targetH = Math.max(4, value * maxBarH);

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

        const spokes = 60;
        for (let i = 0; i < spokes; i++) {
          const angle = (i / spokes) * Math.PI * 2 - Math.PI / 2 + elapsedSec * 0.15;
          const binIdx = Math.floor(Math.pow(i / spokes, 1.6) * (bins.length * 0.65));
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
  }, [isPlaying, isTabHidden, visualizerMode, safePrimary, safeSecondary, height]);

  return (
    <div
      className={[
        "relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#161619] p-4",
        className,
      ].join(" ")}
    >
      {showModeSwitcher && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={[
                "h-2 w-2 rounded-full",
                isPlaying
                  ? visualizerMode === "fl_studio"
                    ? "bg-[#8DF542] shadow-[0_0_8px_#8DF542]"
                    : "bg-[#FA2D48]"
                  : "bg-[#52525B]",
              ].join(" ")}
            />
            <span className="text-xs font-medium text-[#A1A1AA]">
              {isPlaying
                ? isFallbackMode
                  ? "Visualizador reativo"
                  : "Análise FFT ao vivo (2048)"
                : "Em pausa"}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Modo do visualizador"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#111113] p-0.5 ring-1 ring-white/[0.07]"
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
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition",
                    active
                      ? id === "fl_studio"
                        ? "bg-[#8DF542]/18 text-[#C8FF6B] ring-1 ring-[#8DF542]/35"
                        : "bg-white/[0.12] text-white"
                      : "text-[#A1A1AA] hover:text-white",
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
