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
import { IconButton, ScrubSlider } from "@/components/design-system";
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
 * Apple Music-inspired Full-Screen Now Playing view for Desktop & Mobile.
 * - Dynamic blurred album-artwork atmospheric backdrop.
 * - Left column: tactile album artwork (scales gently on play/pause), progress scrub,
 *   full transport controls, volume, speed, sleep timer & video switch.
 * - Right column: large masked synchronized lyrics, Up Next queue, real-time Canvas visualizer,
 *   or podcast/audiobook chapters & bookmarks.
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
  const [lrcStatus, setLrcStatus] = useState<string | null>(null);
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

  // Smooth Apple Music auto-scroll keeping active verse centered
  useEffect(() => {
    if (!isOpen || activeLyricIndex < 0) return;
    if (activeTab !== "lyrics" && mobileSection !== "lyrics") return;
    if (Date.now() < userScrollingUntilRef.current) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeLyricIndex, isOpen, activeTab, mobileSection]);

  // ESC closes fullscreen Now Playing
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
        setLrcStatus(data.error ?? "Não foi possível buscar a letra agora.");
      } else if (data.found && Array.isArray(data.lines) && data.lines.length > 0) {
        const lyricsObj = buildSynchronizedLyricsObject(
          track.id,
          data.lines,
          Boolean(data.isSynced),
          data.attribution ?? "LRCLIB"
        );
        await attachLyricsToTrack(track.id, lyricsObj);
        setLrcStatus("Letra sincronizada carregada!");
      } else {
        setLrcStatus("Nenhuma letra encontrada para esta faixa.");
      }
    } catch {
      setLrcStatus("Erro ao buscar letra.");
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
  };

  const rightPanelContent = (tab: NowPlayingTab) => {
    if (tab === "lyrics") {
      if (lines.length === 0) {
        return (
          <div className="my-auto flex max-w-md flex-col items-start gap-4 rounded-2xl border border-white/10 bg-black/25 p-7 backdrop-blur-md">
            <div>
              <p className="font-display text-lg font-semibold text-white">
                Letra ainda não disponível
              </p>
              <p className="mt-1 text-sm text-white/65">
                {track.type === "music"
                  ? "Você pode tentar buscar a letra sincronizada automaticamente ou alternar para o Visualizador ou a Fila."
                  : "Para podcasts e audiolivros, explore os Capítulos e Marcadores na aba ao lado."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {track.type === "music" && (
                <button
                  type="button"
                  disabled={searchingLrc}
                  onClick={handleFetchLrcLib}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#111113] transition hover:bg-white/90 disabled:opacity-50"
                >
                  {searchingLrc ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Mic2 className="h-3.5 w-3.5" />
                  )}
                  Buscar letra sincronizada
                </button>
              )}
              <button
                type="button"
                onClick={() => setNowPlayingTab("visualizer")}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
              >
                <Activity className="h-3.5 w-3.5" />
                Abrir visualizador
              </button>
            </div>
            {lrcStatus && <p className="text-xs text-amber-200">{lrcStatus}</p>}
          </div>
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
        <div className="h-full overflow-hidden rounded-2xl border border-white/10 bg-black/25 p-5 backdrop-blur-md">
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
            className="bg-black/30 backdrop-blur-md"
          />
        </div>
      );
    }

    // Chapters & Bookmarks
    return (
      <div className="flex h-full flex-col gap-5 overflow-y-auto rounded-2xl border border-white/10 bg-black/25 p-5 backdrop-blur-md">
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
          <form onSubmit={handleAddBookmark} className="flex gap-2">
            <input
              type="text"
              maxLength={500}
              value={bookmarkNote}
              onChange={(e) => setBookmarkNote(e.target.value)}
              placeholder={`Anotação em ${formatDuration(currentTime)}...`}
              className="flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/45 focus:border-white/35 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#111113] hover:bg-white/90"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Marcar
            </button>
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

  const TABS: { id: NowPlayingTab; label: string; icon: typeof Mic2 }[] = [
    { id: "lyrics", label: "Letras", icon: Mic2 },
    { id: "queue", label: "A Seguir", icon: ListMusic },
    { id: "visualizer", label: "Visualizador", icon: Activity },
    { id: "chapters", label: "Capítulos", icon: Bookmark },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 28 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Reproduzindo agora em tela cheia"
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#111113]"
        >
          {/* Apple Music signature dynamic blurred album-art mesh backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverSrc}
              alt=""
              className="h-full w-full scale-125 object-cover opacity-55 blur-[90px] saturate-[1.8] transition-all duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/55 to-black/80" />
          </div>

          {/* Top Bar */}
          <div className="flex shrink-0 items-center justify-between px-5 py-4 md:px-10">
            <button
              type="button"
              onClick={closeNowPlaying}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/20"
            >
              <ChevronDown className="h-4 w-4" />
              Voltar
            </button>

            {/* Desktop Stage Tabs */}
            <div className="hidden items-center gap-1 rounded-full bg-black/30 p-1 backdrop-blur-md ring-1 ring-white/10 lg:flex">
              {TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setNowPlayingTab(id)}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition",
                      active
                        ? "bg-white text-[#111113]"
                        : "text-white/75 hover:text-white",
                    ].join(" ")}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {hasVideo && (
                <button
                  type="button"
                  onClick={() => {
                    closeNowPlaying();
                    toggleMediaMode();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/20"
                >
                  <Film className="h-3.5 w-3.5" />
                  {mediaMode === "video" ? "Áudio" : "Videoclipe"}
                </button>
              )}
              <button
                type="button"
                aria-label="Fechar tela cheia (ESC)"
                onClick={closeNowPlaying}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Main Stage: Desktop 2-Column Split / Mobile Switchable */}
          <div className="mx-auto grid min-h-0 w-full max-w-[1320px] flex-1 grid-cols-1 gap-8 px-6 pb-8 md:px-12 lg:grid-cols-12 lg:items-center lg:gap-12">
            {/* LEFT COLUMN: Apple Music Big Artwork + Full Controls */}
            <div
              className={[
                "mx-auto flex w-full max-w-[400px] flex-col justify-center gap-6 lg:col-span-5",
                mobileSection === "player" ? "flex" : "hidden lg:flex",
              ].join(" ")}
            >
              {/* Tactile Album Art (gently lifts on play, settles on pause — signature Apple Music feel) */}
              <motion.div
                animate={{ scale: isPlaying ? 1 : 0.94 }}
                transition={{ type: "spring", stiffness: 260, damping: 24 }}
                className="aspect-square w-full overflow-hidden rounded-2xl bg-[#1C1C20] shadow-[0_32px_70px_-15px_rgba(0,0,0,0.85)] ring-1 ring-white/15"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverSrc}
                  alt={track.title}
                  className="h-full w-full object-cover"
                />
              </motion.div>

              {/* Title + Artist + Favorite */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="truncate font-display text-2xl font-bold tracking-tight text-white">
                    {track.title}
                  </h1>
                  <p className="mt-0.5 truncate text-sm text-white/70">
                    {track.creator.name} — {track.collection.title}
                  </p>
                </div>
                <IconButton
                  label={isLiked ? "Remover dos favoritos" : "Favoritar"}
                  active={isLiked}
                  onClick={() => toggleLike(track.id)}
                >
                  <Heart
                    className={
                      isLiked
                        ? "h-5 w-5 fill-[#FA2D48] text-[#FA2D48]"
                        : "h-5 w-5 text-white/80"
                    }
                  />
                </IconButton>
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

              {/* Transport Controls */}
              <div className="flex items-center justify-between">
                <IconButton
                  label="Ordem aleatória"
                  active={isShuffled}
                  onClick={toggleShuffle}
                >
                  <Shuffle
                    className={isShuffled ? "h-4.5 w-4.5 text-[#FA2D48]" : "h-4.5 w-4.5 text-white/75"}
                  />
                </IconButton>

                <IconButton label="Anterior" onClick={prevTrack}>
                  <SkipBack className="h-6 w-6 fill-white text-white" />
                </IconButton>

                {isSpokenFormat && (
                  <IconButton
                    label="Retroceder 15s"
                    onClick={() => seekRelative(-15)}
                  >
                    <RotateCcw className="h-5 w-5 text-white/85" />
                  </IconButton>
                )}

                <button
                  type="button"
                  aria-label={isPlaying ? "Pausar" : "Reproduzir"}
                  onClick={togglePlay}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#111113] shadow-2xl transition hover:scale-105 active:scale-95"
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" />
                  ) : (
                    <Play className="h-7 w-7 translate-x-0.5 fill-current" />
                  )}
                </button>

                {isSpokenFormat && (
                  <IconButton
                    label="Avançar 30s"
                    onClick={() => seekRelative(30)}
                  >
                    <RotateCw className="h-5 w-5 text-white/85" />
                  </IconButton>
                )}

                <IconButton label="Próxima" onClick={nextTrack}>
                  <SkipForward className="h-6 w-6 fill-white text-white" />
                </IconButton>

                <IconButton
                  label={`Repetir: ${repeatMode}`}
                  active={repeatMode !== "off"}
                  onClick={cycleRepeat}
                >
                  {repeatMode === "one" ? (
                    <Repeat1 className="h-4.5 w-4.5 text-[#FA2D48]" />
                  ) : (
                    <Repeat
                      className={
                        repeatMode !== "off"
                          ? "h-4.5 w-4.5 text-[#FA2D48]"
                          : "h-4.5 w-4.5 text-white/75"
                      }
                    />
                  )}
                </IconButton>
              </div>

              {/* Volume + Utility Strip */}
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label={isMuted ? "Ativar som" : "Silenciar"}
                    onClick={toggleMute}
                    className="text-white/70 hover:text-white"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                  <ScrubSlider
                    ariaLabel="Volume"
                    value={isMuted ? 0 : volume * 100}
                    max={100}
                    step={5}
                    onChange={(v) => setVolume(v / 100)}
                  />
                </div>

                <div className="flex items-center justify-between text-xs text-white/70">
                  <button
                    type="button"
                    onClick={cycleRate}
                    className="rounded-md bg-white/10 px-2.5 py-1 font-mono text-[11px] text-white hover:bg-white/15"
                  >
                    {playbackRate}x
                  </button>
                  <button
                    type="button"
                    onClick={() => setSleepTimerOpen(true)}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] transition",
                      sleepTimerEndsAt || sleepAtTrackEnd
                        ? "bg-amber-400/20 text-amber-200"
                        : "bg-white/10 text-white/80 hover:bg-white/15",
                    ].join(" ")}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    Sleep Timer
                  </button>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Synchronized Lyrics / Queue / Visualizer / Chapters */}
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

          {/* Mobile Bottom Switcher Bar */}
          <div className="flex shrink-0 items-center justify-around border-t border-white/10 bg-black/40 px-4 py-3 backdrop-blur-md lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSection("player")}
              className={[
                "rounded-full px-3 py-1 text-xs font-medium",
                mobileSection === "player"
                  ? "bg-white text-[#111113]"
                  : "text-white/75",
              ].join(" ")}
            >
              Capa
            </button>
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMobileSection(id);
                  setNowPlayingTab(id);
                }}
                className={[
                  "rounded-full px-3 py-1 text-xs font-medium",
                  mobileSection === id
                    ? "bg-white text-[#111113]"
                    : "text-white/75",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
