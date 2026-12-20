"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Bookmark,
  BookmarkPlus,
  ChevronDown,
  Film,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ScrubSlider } from "@/components/design-system";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassTabs,
} from "@/components/liquid-glass";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { AudioVisualizer } from "@/components/player/AudioVisualizer";
import { QueuePanel } from "@/components/player/QueuePanel";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import {
  isPlayableClientMediaUrl,
  resolvePlayableClientUrl,
} from "@/lib/media/localMediaDb";
import { buildSynchronizedLyricsObject } from "@/lib/media/lrcParser";
import { formatDuration } from "@/lib/security/sanitize";
import { usePlayerStore, type NowPlayingTab } from "@/store/usePlayerStore";
import type { LyricLine, PlaybackRate } from "@/types/media";

const PLAYBACK_RATES: PlaybackRate[] = [0.75, 1, 1.25, 1.5, 2];

/**
 * Full-Screen Now Playing stage (Desktop & Mobile).
 * Clear WebGL2 Liquid Glass controls sit directly over the blurred album artwork backdrop
 * so every button, tab lens, and slider bends the real colours of the music.
 */
export function NowPlayingFullscreen() {
  const isOpen = usePlayerStore((s) => s.isLyricsFullscreen);
  const activeTab = usePlayerStore((s) => s.nowPlayingTab);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const mediaMode = usePlayerStore((s) => s.mediaMode);
  const likedIds = usePlayerStore((s) => s.likedIds);
  const bookmarks = usePlayerStore((s) => s.bookmarks);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepAtTrackEnd = usePlayerStore((s) => s.sleepAtTrackEnd);

  const closeNowPlaying = usePlayerStore((s) => s.closeNowPlaying);
  const setNowPlayingTab = usePlayerStore((s) => s.setNowPlayingTab);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const seekRelative = usePlayerStore((s) => s.seekRelative);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleMediaMode = usePlayerStore((s) => s.toggleMediaMode);
  const toggleLike = usePlayerStore((s) => s.toggleLike);
  const addBookmark = usePlayerStore((s) => s.addBookmark);
  const removeBookmark = usePlayerStore((s) => s.removeBookmark);
  const attachLyricsToTrack = usePlayerStore((s) => s.attachLyricsToTrack);
  const setSleepTimerOpen = usePlayerStore((s) => s.setSleepTimerOpen);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const userScrollingUntilRef = useRef<number>(0);

  const [mobileSection, setMobileSection] = useState<"player" | NowPlayingTab>("player");
  const [searchingLrc, setSearchingLrc] = useState(false);
  const [bookmarkNote, setBookmarkNote] = useState("");

  const track = useMemo(
    () =>
      customItems.find((m) => m.id === currentTrackId) ??
      getMediaById(currentTrackId) ??
      ENRICHED_CATALOG[0]!,
    [currentTrackId, customItems]
  );

  const coverSrc = resolvePlayableClientUrl(track.resolvedCoverUrl);
  const isLiked = likedIds.includes(track.id);
  const isSpokenFormat =
    track.type === "podcast_episode" || track.type === "audiobook_chapter";
  const hasVideo = Boolean(track.videoUrl && isPlayableClientMediaUrl(track.videoUrl));
  const lines = useMemo(() => track.lyrics?.lines ?? [], [track]);
  const trackBookmarks = useMemo(
    () => bookmarks.filter((b) => b.mediaItemId === track.id),
    [bookmarks, track.id]
  );

  const currentMs = currentTime * 1000;
  const activeLyricIndex = useMemo(() => {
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

  useEffect(() => {
    if (!isOpen || activeLyricIndex < 0) return;
    if (activeTab !== "lyrics" && mobileSection !== "lyrics") return;
    if (Date.now() < userScrollingUntilRef.current) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeLyricIndex, isOpen, activeTab, mobileSection]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeNowPlaying();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, closeNowPlaying]);

  const cycleRate = () => {
    const idx = PLAYBACK_RATES.indexOf(playbackRate);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length] ?? 1;
    setPlaybackRate(next);
  };

  const handleVerseClick = (timeMs: number) => {
    requestSeek(timeMs / 1000);
    if (!isPlaying) setIsPlaying(true);
  };

  const handleFetchLrcLib = async () => {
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
        toast.error(data.error ?? "Não foi possível buscar a letra agora.");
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
        toast.info("Nenhuma letra encontrada para esta faixa.");
      }
    } catch {
      toast.error("Erro ao buscar letra.");
    } finally {
      setSearchingLrc(false);
    }
  };

  const handleAddBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    addBookmark(
      track.id,
      currentTime,
      bookmarkNote || `Marcador em ${formatDuration(currentTime)}`
    );
    setBookmarkNote("");
    toast.success(`Marcador salvo em ${formatDuration(currentTime)}`);
  };

  const rightPanelContent = (tab: NowPlayingTab) => {
    if (tab === "lyrics") {
      if (lines.length === 0) {
        return (
          <GlassCard
            tint={0.56}
            blur={8}
            className="my-auto flex max-w-md flex-col items-start gap-4 p-7"
          >
            <div>
              <p className="font-display text-lg font-semibold text-white">
                Letra ainda não disponível
              </p>
              <p className="mt-1 text-sm text-white/70">
                {track.type === "music"
                  ? "Você pode buscar a letra sincronizada automaticamente ou alternar para o Visualizador ou a Fila."
                  : "Para podcasts e audiolivros, explore os Capítulos e Marcadores na aba ao lado."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {track.type === "music" && (
                <GlassButton
                  size="md"
                  material="tinted"
                  disabled={searchingLrc}
                  onClick={handleFetchLrcLib}
                  icon={searchingLrc ? <Loader2 className="animate-spin" /> : <Mic2 />}
                  iconPosition="start"
                  className="bg-white text-[#111113]"
                >
                  Buscar letra
                </GlassButton>
              )}
              <GlassButton
                size="md"
                material="clear"
                tint={0.28}
                icon={<Activity />}
                iconPosition="start"
                onClick={() => setNowPlayingTab("visualizer")}
              >
                Visualizador
              </GlassButton>
            </div>
          </GlassCard>
        );
      }

      return (
        <div
          onWheel={() => {
            userScrollingUntilRef.current = Date.now() + 3500;
          }}
          style={{
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)",
            maskImage:
              "linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)",
          }}
          className="flex h-full flex-col gap-3 overflow-y-auto px-2 py-28 pr-4"
        >
          {lines.map((line, i) => {
            const isActive = i === activeLyricIndex;
            const isPast = i < activeLyricIndex;
            return (
              <motion.button
                key={`${line.timeMs}-${i}`}
                ref={isActive ? activeLineRef : null}
                type="button"
                animate={{
                  scale: isActive ? 1.02 : 1,
                  opacity: isActive ? 1 : isPast ? 0.32 : 0.56,
                }}
                transition={{ duration: 0.28 }}
                onClick={() => handleVerseClick(line.timeMs)}
                className={[
                  "origin-left rounded-xl px-3 py-2 text-left font-display tracking-tight transition-colors hover:bg-white/[0.06] hover:opacity-100",
                  isActive
                    ? "text-2xl font-bold leading-snug text-white md:text-[34px] md:leading-[1.24]"
                    : "text-xl font-semibold leading-snug text-white/85 md:text-[30px] md:leading-[1.26]",
                ].join(" ")}
              >
                {line.text}
              </motion.button>
            );
          })}
        </div>
      );
    }

    if (tab === "queue") {
      return (
        <div className="h-full overflow-hidden rounded-3xl border border-white/10 bg-black/30 p-5 backdrop-blur-md">
          <QueuePanel />
        </div>
      );
    }

    if (tab === "visualizer") {
      return (
        <div className="flex h-full flex-col justify-center">
          <AudioVisualizer
            primaryColor={track.dominantColor}
            secondaryColor={track.secondaryColor}
            coverUrl={track.resolvedCoverUrl}
            trackTitle={track.title}
            height={330}
            showModeSwitcher
            className="bg-black/35 backdrop-blur-md"
          />
        </div>
      );
    }

    // Chapters & Bookmarks
    return (
      <div className="flex h-full flex-col gap-5 overflow-y-auto rounded-3xl border border-white/10 bg-black/30 p-5 backdrop-blur-md">
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-white/60">
            Capítulos ({track.chapters.length})
          </h3>
          {track.chapters.length > 0 ? (
            <div className="space-y-1.5">
              {track.chapters.map((ch) => {
                const isActive =
                  currentTime >= ch.startSeconds &&
                  (ch.endSeconds === undefined || currentTime < ch.endSeconds);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => requestSeek(ch.startSeconds)}
                    className={[
                      "flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm transition",
                      isActive
                        ? "border-white/25 bg-white/15 font-medium text-white"
                        : "border-white/[0.06] bg-white/[0.04] text-white/75 hover:bg-white/10 hover:text-white",
                    ].join(" ")}
                  >
                    <span className="truncate">{ch.title}</span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-white/70">
                      {formatDuration(ch.startSeconds)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-white/55">
              Esta faixa não possui capítulos internos.
            </p>
          )}
        </div>

        <div className="space-y-3 border-t border-white/10 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-white/60">
            Marcadores ({trackBookmarks.length})
          </h3>
          <form onSubmit={handleAddBookmark} className="flex items-center gap-2.5">
            <GlassInput
              size="md"
              maxLength={500}
              value={bookmarkNote}
              onValueChange={setBookmarkNote}
              clearLabel="Limpar anotação"
              placeholder={`Anotação em ${formatDuration(currentTime)}...`}
              tint={0.45}
              className="flex-1"
            />
            <GlassButton
              type="submit"
              size="md"
              material="tinted"
              icon={<BookmarkPlus />}
              iconPosition="start"
              className="bg-white text-[#111113]"
            >
              Marcar
            </GlassButton>
          </form>

          <div className="space-y-1.5">
            {trackBookmarks.map((bm) => (
              <div
                key={bm.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] p-3"
              >
                <button
                  type="button"
                  onClick={() => requestSeek(bm.timestampSeconds)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="font-mono text-xs tabular-nums text-[#FA2D48]">
                    {formatDuration(bm.timestampSeconds)}
                  </span>
                  <p className="mt-0.5 break-words text-xs text-white/90">
                    {bm.note}
                  </p>
                </button>
                <button
                  type="button"
                  aria-label="Remover marcador"
                  onClick={() => removeBookmark(bm.id)}
                  className="rounded p-1 text-white/50 hover:bg-rose-500/20 hover:text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const DESKTOP_TABS = [
    { value: "lyrics" as const, label: "Letras", icon: <Mic2 /> },
    { value: "queue" as const, label: "A Seguir", icon: <ListMusic /> },
    { value: "visualizer" as const, label: "Visualizador", icon: <Activity /> },
    { value: "chapters" as const, label: "Capítulos", icon: <Bookmark /> },
  ];

  const MOBILE_TABS = [
    { value: "player" as const, label: "Capa" },
    { value: "lyrics" as const, label: "Letras" },
    { value: "queue" as const, label: "Fila" },
    { value: "visualizer" as const, label: "Vis." },
    { value: "chapters" as const, label: "Cap." },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Reproduzindo agora em tela cheia"
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#0e0e10]"
        >
          {/* Dynamic blurred album-art atmospheric backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverSrc}
              alt=""
              className="h-full w-full scale-125 object-cover opacity-65 blur-[85px] saturate-[1.8] transition-all duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/50 to-black/80" />
          </div>

          {/* Top Bar (40 px md row) */}
          <div className="flex shrink-0 items-center justify-between gap-3 px-5 py-4 md:px-10">
            <GlassButton
              size="md"
              material="clear"
              tint={0.25}
              icon={<ChevronDown />}
              iconPosition="start"
              onClick={closeNowPlaying}
            >
              Voltar
            </GlassButton>

            {/* Desktop Stage Tabs (Liquid Glass travelling lens) */}
            <div className="hidden lg:block">
              <GlassTabs<NowPlayingTab>
                aria-label="Seção do reprodutor"
                size="md"
                value={activeTab}
                onValueChange={setNowPlayingTab}
                highlightClassName="bg-[#2a2a33]"
                options={DESKTOP_TABS}
              />
            </div>

            <div className="flex items-center gap-2.5">
              {hasVideo && (
                <GlassButton
                  size="md"
                  material="clear"
                  tint={0.25}
                  icon={<Film />}
                  iconPosition="start"
                  onClick={() => {
                    closeNowPlaying();
                    toggleMediaMode();
                  }}
                >
                  {mediaMode === "video" ? "Áudio" : "Videoclipe"}
                </GlassButton>
              )}
              <GlassButton
                size="md"
                material="clear"
                tint={0.25}
                aria-label="Fechar tela cheia (ESC)"
                onClick={closeNowPlaying}
                className="w-10 !px-0"
              >
                <X />
              </GlassButton>
            </div>
          </div>

          {/* Main Stage */}
          <div className="mx-auto grid min-h-0 w-full max-w-[1320px] flex-1 grid-cols-1 gap-8 px-6 pb-8 md:px-12 lg:grid-cols-12 lg:items-center lg:gap-12">
            {/* LEFT COLUMN: Big Artwork + Liquid Glass Transport */}
            <div
              className={[
                "mx-auto flex w-full max-w-[404px] flex-col justify-center gap-5 lg:col-span-5",
                mobileSection === "player" ? "flex" : "hidden lg:flex",
              ].join(" ")}
            >
              {/* Tactile Album Art */}
              <motion.div
                animate={{ scale: isPlaying ? 1 : 0.94 }}
                transition={{ type: "spring", stiffness: 260, damping: 24 }}
                className="aspect-square w-full overflow-hidden rounded-3xl bg-[#1C1C20] shadow-[0_32px_70px_-15px_rgba(0,0,0,0.85)] ring-1 ring-white/15"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverSrc}
                  alt={track.title}
                  className="h-full w-full object-cover"
                />
              </motion.div>

              {/* Title + Artist + Favorite */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="truncate font-display text-2xl font-bold tracking-tight text-white">
                    {track.title}
                  </h1>
                  <p className="mt-0.5 truncate text-sm text-white/70">
                    {track.creator.name} — {track.collection.title}
                  </p>
                </div>
                <GlassButton
                  size="md"
                  material="clear"
                  tint={0.25}
                  aria-label={isLiked ? "Remover dos favoritos" : "Favoritar"}
                  onClick={() => toggleLike(track.id)}
                  className="w-10 !px-0"
                >
                  <Heart className={isLiked ? "fill-[#FA2D48] text-[#FA2D48]" : ""} />
                </GlassButton>
              </div>

              {/* Scrubber */}
              <div>
                <ScrubSlider
                  ariaLabel="Progresso da faixa"
                  value={currentTime}
                  max={duration}
                  showTimePreview
                  step={5}
                  onChange={requestSeek}
                />
                <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-white/65">
                  <span>{formatDuration(currentTime)}</span>
                  <span>-{formatDuration(Math.max(0, duration - currentTime))}</span>
                </div>
              </div>

              {/* Liquid Glass Transport Row (48 px lg height) */}
              <div className="flex items-center justify-center gap-3">
                <GlassButtonGroup
                  size="lg"
                  material="clear"
                  tint={0.25}
                  aria-label="Controles anteriores"
                >
                  <GlassButtonGroupItem
                    aria-label="Ordem aleatória"
                    onClick={toggleShuffle}
                    className={isShuffled ? "px-2.5 text-[#FA2D48]" : "px-2.5"}
                  >
                    <Shuffle />
                  </GlassButtonGroupItem>
                  <GlassButtonGroupItem
                    aria-label="Anterior"
                    onClick={prevTrack}
                    className="px-2.5"
                  >
                    <SkipBack className="fill-current" />
                  </GlassButtonGroupItem>
                  {isSpokenFormat && (
                    <GlassButtonGroupItem
                      aria-label="Retroceder 15s"
                      onClick={() => seekRelative(-15)}
                      className="px-2.5"
                    >
                      <RotateCcw />
                    </GlassButtonGroupItem>
                  )}
                </GlassButtonGroup>

                <GlassButton
                  size="lg"
                  material="tinted"
                  aria-label={isPlaying ? "Pausar" : "Reproduzir"}
                  onClick={togglePlay}
                  className="w-14 !px-0 bg-white text-[#111113]"
                >
                  {isPlaying ? (
                    <Pause className="fill-current" />
                  ) : (
                    <Play className="translate-x-0.5 fill-current" />
                  )}
                </GlassButton>

                <GlassButtonGroup
                  size="lg"
                  material="clear"
                  tint={0.25}
                  aria-label="Controles seguintes"
                >
                  {isSpokenFormat && (
                    <GlassButtonGroupItem
                      aria-label="Avançar 30s"
                      onClick={() => seekRelative(30)}
                      className="px-2.5"
                    >
                      <RotateCw />
                    </GlassButtonGroupItem>
                  )}
                  <GlassButtonGroupItem
                    aria-label="Próxima"
                    onClick={nextTrack}
                    className="px-2.5"
                  >
                    <SkipForward className="fill-current" />
                  </GlassButtonGroupItem>
                  <GlassButtonGroupItem
                    aria-label={`Repetir: ${repeatMode}`}
                    onClick={cycleRepeat}
                    className={repeatMode !== "off" ? "px-2.5 text-[#FA2D48]" : "px-2.5"}
                  >
                    {repeatMode === "one" ? <Repeat1 /> : <Repeat />}
                  </GlassButtonGroupItem>
                </GlassButtonGroup>
              </div>

              {/* Liquid Glass Volume Lens + Utility Row */}
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <GlassButton
                    size="sm"
                    material="clear"
                    tint={0.25}
                    aria-label={isMuted ? "Ativar som" : "Silenciar"}
                    onClick={toggleMute}
                    className="w-8 !px-0"
                  >
                    {isMuted || volume === 0 ? <VolumeX /> : <Volume2 />}
                  </GlassButton>
                  <div className="flex-1">
                    <RangeSlider
                      label=""
                      showValue={false}
                      size="sm"
                      color="#FA2D48"
                      lensScale={0.8}
                      value={isMuted ? 0 : Math.round(volume * 100)}
                      min={0}
                      max={100}
                      step={1}
                      onChange={(v) => setVolume(v / 100)}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-center">
                  <GlassButtonGroup
                    size="sm"
                    material="clear"
                    tint={0.25}
                    aria-label="Velocidade e temporizador"
                  >
                    <GlassButtonGroupItem
                      aria-label={`Velocidade ${playbackRate}x`}
                      onClick={cycleRate}
                      className="font-mono text-xs tabular-nums"
                    >
                      {playbackRate}x
                    </GlassButtonGroupItem>
                    <GlassButtonGroupSeparator />
                    <GlassButtonGroupItem
                      onClick={() => setSleepTimerOpen(true)}
                      className={
                        sleepTimerEndsAt || sleepAtTrackEnd ? "text-amber-300" : ""
                      }
                    >
                      <Moon />
                      <span>Sleep Timer</span>
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <div
              className={[
                "flex h-full min-h-0 flex-col lg:col-span-7",
                mobileSection !== "player" ? "flex" : "hidden lg:flex",
              ].join(" ")}
            >
              {rightPanelContent(
                mobileSection !== "player" ? mobileSection : activeTab
              )}
            </div>
          </div>

          {/* Mobile Bottom Glass Tabs */}
          <div className="flex shrink-0 items-center justify-center border-t border-white/10 bg-black/40 px-4 py-3 backdrop-blur-md lg:hidden">
            <GlassTabs<"player" | NowPlayingTab>
              aria-label="Alternar visualização mobile"
              size="sm"
              value={mobileSection}
              onValueChange={(next) => {
                setMobileSection(next);
                if (next !== "player") setNowPlayingTab(next);
              }}
              highlightClassName="bg-[#2a2a33]"
              options={MOBILE_TABS}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
