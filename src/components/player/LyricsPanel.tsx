"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Maximize2, Minimize2, Pause, Play, Sparkles, X } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { toast } from "@/components/liquid-glass/glass-toast";
import { AudioVisualizer } from "@/components/player/AudioVisualizer";
import { KaraokeLyrics } from "@/components/player/KaraokeLyrics";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { buildSynchronizedLyricsObject } from "@/lib/media/lrcParser";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { safeHexColor } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { LyricLine } from "@/types/media";

export interface LyricsPanelProps {
  variant: "drawer" | "fullscreen";
}

export function LyricsPanel({ variant }: LyricsPanelProps) {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const duration = usePlayerStore((s) => s.duration);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLyricsFullscreen = usePlayerStore((s) => s.isLyricsFullscreen);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setLyricsFullscreen = usePlayerStore((s) => s.setLyricsFullscreen);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);
  const attachLyricsToTrack = usePlayerStore((s) => s.attachLyricsToTrack);

  const [searchingLrc, setSearchingLrc] = useState(false);

  const track = useMemo(
    () =>
      customItems.find((m) => m.id === currentTrackId) ??
      getMediaById(currentTrackId) ??
      ENRICHED_CATALOG[0]!,
    [currentTrackId, customItems]
  );
  const lines = useMemo(() => track.lyrics?.lines ?? [], [track]);
  const isSpotifyTrack = track.source === "spotify" && Boolean(track.spotifyUri);

  const handleFetchFromLrcLib = async () => {
    setSearchingLrc(true);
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
        toast.error(data.error ?? "Não foi possível consultar o LRCLIB.");
      } else if (data.found && Array.isArray(data.lines) && data.lines.length > 0) {
        const lyricsObj = buildSynchronizedLyricsObject(
          track.id,
          data.lines,
          Boolean(data.isSynced),
          data.attribution ?? "LRCLIB"
        );
        await attachLyricsToTrack(track.id, lyricsObj);
        toast.success("Letra sincronizada carregada!");
      } else {
        toast.info("Nenhuma letra encontrada no LRCLIB para esta faixa.");
      }
    } catch {
      toast.error("Erro ao buscar letra no LRCLIB.");
    } finally {
      setSearchingLrc(false);
    }
  };

  useEffect(() => {
    if (variant !== "fullscreen" || !isLyricsFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLyricsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [variant, isLyricsFullscreen, setLyricsFullscreen]);

  if (variant === "drawer") {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-semibold text-white">
              {track.title}
            </h3>
            <p className="truncate text-xs text-[#A1A1AA]">{track.creator.name}</p>
          </div>
          <GlassButton
            size="sm"
            material="clear"
            tint={0.35}
            icon={<Maximize2 />}
            iconPosition="start"
            onClick={() => setLyricsFullscreen(true)}
            title="Abrir letras em tela cheia"
          >
            Tela cheia
          </GlassButton>
        </div>

        {/* Compact visualizer preview inside drawer */}
        <AudioVisualizer
          primaryColor={track.dominantColor}
          secondaryColor={track.secondaryColor}
          coverUrl={track.resolvedCoverUrl}
          trackTitle={track.title}
          height={104}
          showModeSwitcher={false}
          className="shrink-0 p-2"
        />

        {lines.length > 0 ? (
          <div className="min-h-0 flex-1">
            <KaraokeLyrics
              key={track.id}
              lines={lines}
              durationSeconds={duration || track.durationSeconds}
              accentColor={track.dominantColor}
              isSpotifyTrack={isSpotifyTrack}
              variant="drawer"
              sourceAttribution={track.lyrics?.sourceAttribution}
            />
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs text-[#A1A1AA]">
            <p>Esta faixa ainda não possui letra sincronizada anexada.</p>
            {track.type === "music" && (
              <GlassButton
                size="sm"
                material="tinted"
                disabled={searchingLrc}
                onClick={handleFetchFromLrcLib}
                icon={searchingLrc ? <Loader2 className="animate-spin" /> : <Sparkles />}
                iconPosition="start"
                className="w-full bg-white text-[#111113]"
              >
                Buscar letra (LRCLIB)
              </GlassButton>
            )}
            <button
              type="button"
              onClick={() => setContextPanel("chapters")}
              className="block font-medium text-[#FA2D48] hover:underline"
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
          className="fixed inset-0 z-50 flex flex-col bg-[#0E0E10]/96 backdrop-blur-3xl"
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
                <p className="text-xs text-[#A1A1AA]">
                  {track.creator.name} · {track.collection.title}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <GlassButton
                size="md"
                material="tinted"
                aria-label={isPlaying ? "Pausar" : "Reproduzir"}
                onClick={togglePlay}
                className="w-10 !px-0 bg-white text-[#111113]"
              >
                {isPlaying ? (
                  <Pause className="fill-current" />
                ) : (
                  <Play className="translate-x-0.5 fill-current" />
                )}
              </GlassButton>
              <GlassButton
                size="md"
                material="clear"
                tint={0.35}
                aria-label="Sair da tela cheia (ESC)"
                onClick={() => setLyricsFullscreen(false)}
                className="w-10 !px-0"
              >
                <Minimize2 />
              </GlassButton>
              <GlassButton
                size="md"
                material="clear"
                tint={0.35}
                aria-label="Fechar"
                onClick={() => setLyricsFullscreen(false)}
                className="w-10 !px-0"
              >
                <X />
              </GlassButton>
            </div>
          </div>

          {/* Two-column immersive stage */}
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
              <p className="text-center font-mono text-xs text-[#A1A1AA]">
                Clique em qualquer verso ou palavra para saltar exatamente para aquele instante
              </p>
            </div>

            <div className="flex h-full min-h-0 flex-col lg:col-span-7">
              {lines.length > 0 ? (
                <KaraokeLyrics
                  key={track.id}
                  lines={lines}
                  durationSeconds={duration || track.durationSeconds}
                  accentColor={track.dominantColor}
                  isSpotifyTrack={isSpotifyTrack}
                  variant="stage"
                  sourceAttribution={track.lyrics?.sourceAttribution}
                />
              ) : (
                <div className="my-auto rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
                  <p className="font-display text-lg font-semibold text-white">
                    Esta faixa não possui letra sincronizada
                  </p>
                  <p className="mt-1 text-sm text-[#A1A1AA]">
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
