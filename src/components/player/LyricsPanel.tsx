"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Maximize2, Minimize2, Pause, Play, Sparkles, X } from "lucide-react";
import { IconButton } from "@/components/design-system";
import { AudioVisualizer } from "@/components/player/AudioVisualizer";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { buildSynchronizedLyricsObject } from "@/lib/media/lrcParser";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration, safeHexColor } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { LyricLine } from "@/types/media";

export interface LyricsPanelProps {
  variant: "drawer" | "fullscreen";
}

export function LyricsPanel({ variant }: LyricsPanelProps) {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLyricsFullscreen = usePlayerStore((s) => s.isLyricsFullscreen);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const setLyricsFullscreen = usePlayerStore((s) => s.setLyricsFullscreen);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);
  const attachLyricsToTrack = usePlayerStore((s) => s.attachLyricsToTrack);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const userScrollingUntilRef = useRef<number>(0);
  const [searchingLrc, setSearchingLrc] = useState(false);
  const [lrcStatus, setLrcStatus] = useState<string | null>(null);

  const track = useMemo(
    () =>
      customItems.find((m) => m.id === currentTrackId) ??
      getMediaById(currentTrackId) ??
      ENRICHED_CATALOG[0]!,
    [currentTrackId, customItems]
  );
  const lines = useMemo(() => track.lyrics?.lines ?? [], [track]);
  const currentMs = currentTime * 1000;

  const handleFetchFromLrcLib = async () => {
    setSearchingLrc(true);
    setLrcStatus(null);
    try {
      const params = new URLSearchParams({
        trackName: track.title,
        artistName:
          track.creator.name === "Biblioteca Local" ? "" : track.creator.name,
        duration: String(track.durationSeconds),
      });
      const res = await fetch(`/api/lyrics/search?${params.toString()}`);
      const data = (await res.json()) as {
        found?: boolean;
        isSynced?: boolean;
        lines?: LyricLine[];
        attribution?: string;
        error?: string;
      };
      if (!res.ok) {
        setLrcStatus(data.error ?? "Não foi possível consultar o LRCLIB.");
      } else if (data.found && Array.isArray(data.lines) && data.lines.length > 0) {
        const lyricsObj = buildSynchronizedLyricsObject(
          track.id,
          data.lines,
          Boolean(data.isSynced),
          data.attribution ?? "LRCLIB"
        );
        await attachLyricsToTrack(track.id, lyricsObj);
        setLrcStatus("Letra carregada e salva!");
      } else {
        setLrcStatus("Nenhuma letra encontrada no LRCLIB para esta faixa.");
      }
    } catch {
      setLrcStatus("Erro ao buscar letra no LRCLIB.");
    } finally {
      setSearchingLrc(false);
    }
  };

  // Determine exact active lyric index
  const activeIndex = useMemo(() => {
    if (lines.length === 0) return -1;
    let found = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line && currentMs >= line.timeMs) {
        found = i;
      } else {
        break;
      }
    }
    return found;
  }, [lines, currentMs]);

  // Smooth auto-scroll keeping active stanza centered (pauses briefly when user scrolls manually)
  useEffect(() => {
    if (activeIndex < 0) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeIndex, variant, isLyricsFullscreen]);

  // ESC closes fullscreen lyrics
  useEffect(() => {
    if (variant !== "fullscreen" || !isLyricsFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLyricsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [variant, isLyricsFullscreen, setLyricsFullscreen]);

  const handleVerseClick = (timeMs: number) => {
    requestSeek(timeMs / 1000);
    if (!isPlaying) setIsPlaying(true);
  };

  if (variant === "drawer") {
    return (
      <div className="flex h-full flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-semibold text-white">
              {track.title}
            </h3>
            <p className="truncate text-xs text-[#9CA4B8]">{track.creator.name}</p>
          </div>
          <button
            type="button"
            onClick={() => setLyricsFullscreen(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/15"
            title="Abrir letras em tela cheia"
          >
            <Maximize2 className="h-3 w-3" />
            Tela cheia
          </button>
        </div>

        {/* Compact visualizer preview inside drawer */}
        <AudioVisualizer
          primaryColor={track.dominantColor}
          secondaryColor={track.secondaryColor}
          coverUrl={track.resolvedCoverUrl}
          trackTitle={track.title}
          height={110}
          showModeSwitcher={false}
          className="p-2"
        />

        {lines.length > 0 ? (
          <div
            onWheel={() => {
              userScrollingUntilRef.current = Date.now() + 3500;
            }}
            className="flex-1 space-y-2 overflow-y-auto py-8 pr-1"
          >
            {lines.map((line, i) => {
              const isActive = i === activeIndex;
              const isPast = i < activeIndex;
              return (
                <button
                  key={`${line.timeMs}-${i}`}
                  ref={isActive ? activeLineRef : null}
                  type="button"
                  onClick={() => handleVerseClick(line.timeMs)}
                  className={[
                    "group flex w-full items-baseline justify-between gap-3 rounded-xl px-3 py-2 text-left transition-all duration-300",
                    isActive
                      ? "scale-[1.02] bg-white/12 text-base font-semibold text-white shadow-[0_0_24px_-8px_var(--ambient-primary)]"
                      : isPast
                        ? "text-sm text-[#9CA4B8]/60 hover:bg-white/[0.04] hover:text-white"
                        : "text-sm text-[#9CA4B8] hover:bg-white/[0.05] hover:text-white",
                  ].join(" ")}
                >
                  <span>{line.text}</span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#697288] opacity-0 transition group-hover:opacity-100">
                    {formatDuration(line.timeMs / 1000)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-[#9CA4B8]">
            <p>Esta faixa ainda não possui letra sincronizada anexada.</p>
            {track.type === "music" && (
              <button
                type="button"
                disabled={searchingLrc}
                onClick={handleFetchFromLrcLib}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/12 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/20 disabled:opacity-50"
              >
                {searchingLrc ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[var(--ambient-primary)]" />
                )}
                Buscar letra sincronizada (LRCLIB)
              </button>
            )}
            {lrcStatus && <p className="text-[11px] text-amber-200">{lrcStatus}</p>}
            <button
              type="button"
              onClick={() => setContextPanel("chapters")}
              className="block font-medium text-[var(--ambient-primary)] hover:underline"
            >
              Ver capítulos e marcadores →
            </button>
          </div>
        )}
      </div>
    );
  }

  // FULLSCREEN IMMERSIVE LYRICS + VISUALIZER OVERLAY
  return (
    <AnimatePresence>
      {isLyricsFullscreen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28 }}
          role="dialog"
          aria-modal="true"
          aria-label="Letras sincronizadas em tela cheia"
          className="fixed inset-0 z-50 flex flex-col bg-[#0B0D12]/96 backdrop-blur-3xl"
          style={{
            backgroundImage: `radial-gradient(circle at 20% 25%, ${safeHexColor(track.dominantColor)}38 0%, transparent 55%), radial-gradient(circle at 80% 75%, ${safeHexColor(track.secondaryColor, "#5C7CFA")}30 0%, transparent 55%)`,
          }}
        >
          {/* Top bar */}
          <div className="flex items-center justify-between px-6 py-5 md:px-10">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolvePlayableClientUrl(track.resolvedCoverUrl)}
                alt={track.title}
                className="h-11 w-11 rounded-xl object-cover ring-1 ring-white/20"
              />
              <div>
                <p className="font-display text-base font-bold text-white">
                  {track.title}
                </p>
                <p className="text-xs text-[#9CA4B8]">
                  {track.creator.name} · {track.collection.title}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <IconButton
                label={isPlaying ? "Pausar" : "Reproduzir"}
                variant="accent"
                onClick={togglePlay}
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                )}
              </IconButton>
              <IconButton
                label="Sair da tela cheia (ESC)"
                variant="solid"
                onClick={() => setLyricsFullscreen(false)}
              >
                <Minimize2 className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Fechar"
                variant="ghost"
                onClick={() => setLyricsFullscreen(false)}
              >
                <X className="h-5 w-5" />
              </IconButton>
            </div>
          </div>

          {/* Two-column immersive stage: Left = Cover + Visualizer, Right = Synced Lyrics */}
          <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-1 gap-8 px-6 pb-10 md:px-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center gap-5 lg:col-span-5">
              <AudioVisualizer
                primaryColor={track.dominantColor}
                secondaryColor={track.secondaryColor}
                coverUrl={track.resolvedCoverUrl}
                trackTitle={track.title}
                height={260}
                showModeSwitcher
              />
              <p className="text-center font-mono text-xs text-[#9CA4B8]">
                Clique em qualquer verso para pular o áudio exatamente para aquele instante
              </p>
            </div>

            <div
              onWheel={() => {
                userScrollingUntilRef.current = Date.now() + 3500;
              }}
              className="flex min-h-0 flex-col gap-3 overflow-y-auto py-24 pr-2 lg:col-span-7"
            >
              {lines.length > 0 ? (
                lines.map((line, i) => {
                  const isActive = i === activeIndex;
                  const isPast = i < activeIndex;
                  return (
                    <motion.button
                      key={`${line.timeMs}-${i}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      animate={{
                        scale: isActive ? 1.03 : 1,
                        opacity: isActive ? 1 : isPast ? 0.36 : 0.62,
                      }}
                      transition={{ duration: 0.3 }}
                      onClick={() => handleVerseClick(line.timeMs)}
                      className={[
                        "origin-left rounded-2xl px-4 py-3 text-left font-display transition-colors hover:bg-white/[0.05] hover:opacity-100",
                        isActive
                          ? "text-2xl font-bold text-white drop-shadow-[0_0_24px_var(--ambient-primary)] md:text-4xl"
                          : "text-xl font-medium text-[#D1D7E6] md:text-3xl",
                      ].join(" ")}
                    >
                      {line.text}
                    </motion.button>
                  );
                })
              ) : (
                <div className="my-auto rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
                  <p className="font-display text-lg font-semibold text-white">
                    Esta faixa não possui letra sincronizada
                  </p>
                  <p className="mt-1 text-sm text-[#9CA4B8]">
                    Aproveite o visualizador em tempo real ao lado nos modos Ondas, Espectro ou Pulso Radial.
                  </p>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
