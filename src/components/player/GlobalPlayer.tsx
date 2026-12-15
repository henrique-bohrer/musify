"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bookmark,
  ChevronUp,
  Film,
  Heart,
  ListMusic,
  Maximize2,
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
  Volume2,
  VolumeX,
} from "lucide-react";
import { IconButton, ScrubSlider } from "@/components/design-system";
import { FlStudioMiniScope } from "@/components/player/FlStudioMiniScope";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { ensureClientSession, syncProgressToServer } from "@/lib/api/clientSync";
import { webAudioEngine } from "@/lib/audio/webAudioEngine";
import {
  isPlayableClientMediaUrl,
  resolvePlayableClientUrl,
} from "@/lib/media/localMediaDb";
import { spotifyWebPlayback } from "@/lib/spotify/webPlaybackEngine";
import { formatDuration } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { PlaybackRate } from "@/types/media";

const PLAYBACK_RATES: PlaybackRate[] = [0.75, 1, 1.25, 1.5, 2];

// Shared singleton reference to the active HTMLAudioElement so Phase 3's Web Audio Engine can connect once.
let sharedAudioElement: HTMLAudioElement | null = null;
export function getSharedAudioElement(): HTMLAudioElement | null {
  return sharedAudioElement;
}

export function GlobalPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSavedRef = useRef<number>(0);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const seekRequest = usePlayerStore((s) => s.seekRequest);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const mediaMode = usePlayerStore((s) => s.mediaMode);
  const mediaError = usePlayerStore((s) => s.mediaError);
  const contextPanel = usePlayerStore((s) => s.contextPanel);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepAtTrackEnd = usePlayerStore((s) => s.sleepAtTrackEnd);
  const likedIds = usePlayerStore((s) => s.likedIds);

  const hydrateFromStorage = usePlayerStore((s) => s.hydrateFromStorage);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const setCurrentTime = usePlayerStore((s) => s.setCurrentTime);
  const setDuration = usePlayerStore((s) => s.setDuration);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const clearSeekRequest = usePlayerStore((s) => s.clearSeekRequest);
  const seekRelative = usePlayerStore((s) => s.seekRelative);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleMediaMode = usePlayerStore((s) => s.toggleMediaMode);
  const setMediaError = usePlayerStore((s) => s.setMediaError);
  const setSpotifyEmbedTrackId = usePlayerStore((s) => s.setSpotifyEmbedTrackId);
  const saveProgress = usePlayerStore((s) => s.saveProgress);
  const toggleLike = usePlayerStore((s) => s.toggleLike);
  const toggleContextPanel = usePlayerStore((s) => s.toggleContextPanel);
  const openNowPlaying = usePlayerStore((s) => s.openNowPlaying);
  const setSleepTimerOpen = usePlayerStore((s) => s.setSleepTimerOpen);
  const setSleepTimerMinutes = usePlayerStore((s) => s.setSleepTimerMinutes);

  const [sleepTickMs, setSleepTickMs] = useState<number>(() => Date.now());
  const sleepRemainingSec =
    sleepTimerEndsAt !== null
      ? Math.max(0, Math.ceil((sleepTimerEndsAt - sleepTickMs) / 1000))
      : null;

  const customItems = usePlayerStore((s) => s.customItems);
  const track = useMemo(
    () =>
      customItems.find((m) => m.id === currentTrackId) ??
      getMediaById(currentTrackId) ??
      ENRICHED_CATALOG[0]!,
    [currentTrackId, customItems]
  );
  const isLiked = likedIds.includes(track.id);
  const isSpotifyTrack = track.source === "spotify" && Boolean(track.spotifyUri);
  const isSpokenFormat =
    track.type === "podcast_episode" || track.type === "audiobook_chapter";
  const hasVideo = Boolean(track.videoUrl && isPlayableClientMediaUrl(track.videoUrl));
  const coverSrc = resolvePlayableClientUrl(track.resolvedCoverUrl);

  const lastStartedSpotifyUriRef = useRef<string | null>(null);

  // Hydrate persisted progress/playlists/bookmarks & bootstrap secure HttpOnly session once
  useEffect(() => {
    hydrateFromStorage();
    void ensureClientSession();
  }, [hydrateFromStorage]);

  // Sync external DRM playback flag so FL Studio visualizer reacts immediately on Spotify tracks
  useEffect(() => {
    webAudioEngine.setExternalPlayback(isSpotifyTrack);
  }, [isSpotifyTrack]);

  // Register shared audio ref
  useEffect(() => {
    sharedAudioElement = audioRef.current;
    return () => {
      sharedAudioElement = null;
    };
  }, []);

  // Load new track source safely (skip HTML5 audio source swap for Spotify Web Playback SDK tracks)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isSpotifyTrack) {
      if (!audio.paused) audio.pause();
      return;
    }

    // Pause Spotify Web Playback SDK & close embed fallback when switching back to local/catalog tracks
    setSpotifyEmbedTrackId(null);
    if (lastStartedSpotifyUriRef.current) {
      lastStartedSpotifyUriRef.current = null;
      void spotifyWebPlayback.pause();
    }

    if (!isPlayableClientMediaUrl(track.audioUrl)) {
      setMediaError("Fonte de áudio bloqueada por validação de segurança.");
      setIsPlaying(false);
      return;
    }

    const expectedPath = track.audioUrl.startsWith("blob:")
      ? track.audioUrl
      : new URL(track.audioUrl, window.location.origin).href;
    if (audio.src !== expectedPath) {
      audio.src = track.audioUrl;
      audio.load();
    }
    audio.playbackRate = playbackRate;
    audio.volume = isMuted ? 0 : volume;
  }, [track.audioUrl, isSpotifyTrack, playbackRate, volume, isMuted, setMediaError, setIsPlaying, setSpotifyEmbedTrackId]);

  // Spotify Web Playback SDK controller with automatic Embed fallback for Free / all Spotify plans
  useEffect(() => {
    if (!isSpotifyTrack || !track.spotifyUri) return;

    const uri = track.spotifyUri;
    const rawSpotifyId = uri.split(":")[2] ?? null;

    if (isPlaying) {
      if (lastStartedSpotifyUriRef.current !== uri) {
        lastStartedSpotifyUriRef.current = uri;
        const startMs = Math.floor(usePlayerStore.getState().currentTime * 1000);
        void spotifyWebPlayback.playUri(uri, startMs).then((res) => {
          if (res.ok) {
            setSpotifyEmbedTrackId(null);
          } else {
            // Automatic fallback for Spotify Free or browsers without DRM: open embedded Spotify player
            if (rawSpotifyId) {
              setSpotifyEmbedTrackId(rawSpotifyId);
              setMediaError(null);
            } else if (res.error) {
              setMediaError(res.error);
            }
            setIsPlaying(false);
            lastStartedSpotifyUriRef.current = null;
          }
        });
      } else {
        void spotifyWebPlayback.resume();
      }
    } else if (lastStartedSpotifyUriRef.current === uri) {
      void spotifyWebPlayback.pause();
    }
  }, [isSpotifyTrack, track.spotifyUri, isPlaying, setMediaError, setIsPlaying, setSpotifyEmbedTrackId]);

  // Sync Spotify Web Playback SDK seek, volume & progress ticker
  useEffect(() => {
    if (!isSpotifyTrack) return;
    void spotifyWebPlayback.setVolume(isMuted ? 0 : volume);
  }, [isSpotifyTrack, volume, isMuted]);

  useEffect(() => {
    if (!isSpotifyTrack || !seekRequest) return;
    void spotifyWebPlayback.seek(seekRequest.time * 1000);
    clearSeekRequest();
  }, [isSpotifyTrack, seekRequest, clearSeekRequest]);

  useEffect(() => {
    if (!isSpotifyTrack || !isPlaying) return;
    const id = window.setInterval(() => {
      const snap = spotifyWebPlayback.getSnapshot();
      if (snap.durationMs > 0) {
        setDuration(Math.round(snap.durationMs / 1000));
      }
      if (!snap.isPaused) {
        setCurrentTime(
          Math.min(
            usePlayerStore.getState().duration,
            usePlayerStore.getState().currentTime + 0.5
          )
        );
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [isSpotifyTrack, isPlaying, setCurrentTime, setDuration]);

  // Apply explicit seek requests cleanly (HTML5 audio)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !seekRequest || mediaMode === "video" || isSpotifyTrack) return;

    const applySeek = () => {
      try {
        audio.currentTime = seekRequest.time;
      } catch {
        // Ignore if metadata not loaded yet
      }
      clearSeekRequest();
    };

    if (audio.readyState >= 1) {
      applySeek();
    } else {
      const onLoaded = () => {
        applySeek();
        audio.removeEventListener("loadedmetadata", onLoaded);
      };
      audio.addEventListener("loadedmetadata", onLoaded);
      return () => audio.removeEventListener("loadedmetadata", onLoaded);
    }
    return undefined;
  }, [seekRequest, mediaMode, isSpotifyTrack, clearSeekRequest]);

  // Sync play/pause state with HTMLAudioElement (paused when video mode owns playback)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (mediaMode === "video" || isSpotifyTrack) {
      if (!audio.paused) audio.pause();
      return;
    }

    if (isPlaying) {
      webAudioEngine.connectElement(audio);
      void webAudioEngine.resume();
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch((err: unknown) => {
          const errName = err instanceof Error ? err.name : "";
          if (errName === "NotAllowedError") {
            setMediaError("Clique em Play para iniciar o áudio (política do navegador).");
            setIsPlaying(false);
          }
        });
      }
    } else {
      if (!audio.paused) {
        audio.pause();
        saveProgress(track.id, audio.currentTime);
      }
    }
  }, [isPlaying, mediaMode, isSpotifyTrack, track.id, saveProgress, setIsPlaying, setMediaError]);

  // Keep volume & playbackRate synced
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = isMuted ? 0 : volume;
    audio.playbackRate = playbackRate;
  }, [volume, isMuted, playbackRate]);

  // Persist progress on page unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      const s = usePlayerStore.getState();
      if (s.currentTime > 1) {
        s.saveProgress(s.currentTrackId, s.currentTime);
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Sleep Timer ticker
  useEffect(() => {
    if (!sleepTimerEndsAt) return;

    const id = window.setInterval(() => {
      const now = Date.now();
      setSleepTickMs(now);
      if (sleepTimerEndsAt - now <= 0) {
        setIsPlaying(false);
        setSleepTimerMinutes(null);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt, setIsPlaying, setSleepTimerMinutes]);

  // Global keyboard shortcuts (Space, Arrows, M, L, Q)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seekRelative(event.shiftKey ? 30 : 5);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekRelative(event.shiftKey ? -15 : -5);
      } else if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        toggleMute();
      } else if (event.key === "l" || event.key === "L") {
        event.preventDefault();
        toggleContextPanel("lyrics");
      } else if (event.key === "q" || event.key === "Q") {
        event.preventDefault();
        toggleContextPanel("queue");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, seekRelative, toggleMute, toggleContextPanel]);

  const cyclePlaybackRate = () => {
    const idx = PLAYBACK_RATES.indexOf(playbackRate);
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length] ?? 1;
    setPlaybackRate(nextRate);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      {/* Persistent HTML5 Audio Engine */}
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onTimeUpdate={(e) => {
          if (mediaMode === "video") return;
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          // Throttled auto-save every 10 seconds (local-first + CSRF-protected backend sync)
          const now = Date.now();
          if (now - lastSavedRef.current > 10000 && t > 1) {
            lastSavedRef.current = now;
            saveProgress(track.id, t);
            void syncProgressToServer({
              mediaItemId: track.id,
              collectionId: track.collectionId,
              positionSeconds: Math.floor(t),
              playbackRate,
              isCompleted: false,
            });
          }
        }}
        onEnded={() => {
          if (mediaMode === "video") return;
          saveProgress(track.id, duration, true);
          nextTrack();
        }}
        onError={() => {
          setMediaError("Não foi possível carregar o fluxo de áudio.");
          setIsPlaying(false);
        }}
      />

      {/* Desktop Full-Width Docked Player (Apple Music / SoundCloud restraint) */}
      <footer
        aria-label="Player global de mídia"
        className="dock-bar fixed inset-x-0 bottom-0 z-40 hidden h-[76px] px-5 lg:block"
      >
        <div className="mx-auto flex h-full max-w-[1680px] items-center justify-between gap-6">
          {/* Left: Track identity (clicking opens Apple Music Full-Screen Now Playing) */}
          <div className="flex min-w-0 flex-1 basis-[28%] items-center gap-3">
            <button
              type="button"
              onClick={() => openNowPlaying()}
              className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-[#1C1C20] ring-1 ring-white/10"
              title="Abrir música em tela cheia"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverSrc}
                alt={`Capa de ${track.title}`}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            </button>
            <button
              type="button"
              onClick={() => openNowPlaying()}
              title="Abrir música em tela cheia"
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate text-[13px] font-semibold text-[#F5F5F7] hover:underline">
                {track.title}
              </p>
              <p className="truncate text-xs text-[#A1A1AA]">
                {track.creator.name} · {track.collection.title}
              </p>
              {mediaError && (
                <p className="truncate text-[11px] text-amber-300" role="status">
                  {mediaError}
                </p>
              )}
            </button>
            <IconButton
              label={isLiked ? "Remover dos favoritos" : "Adicionar aos favoritos"}
              active={isLiked}
              size="sm"
              onClick={() => toggleLike(track.id)}
            >
              <Heart className={isLiked ? "h-4 w-4 fill-[#FA2D48] text-[#FA2D48]" : "h-4 w-4"} />
            </IconButton>
          </div>

          {/* Center: Transport + Scrubber */}
          <div className="flex flex-1 basis-[44%] flex-col items-center gap-1">
            <div className="flex items-center gap-2">
              <IconButton
                label="Ordem aleatória"
                active={isShuffled}
                size="sm"
                onClick={toggleShuffle}
              >
                <Shuffle className="h-4 w-4" />
              </IconButton>

              <IconButton label="Anterior" size="sm" onClick={prevTrack}>
                <SkipBack className="h-4 w-4 fill-current" />
              </IconButton>

              {isSpokenFormat && (
                <IconButton
                  label="Retroceder 15 segundos"
                  size="sm"
                  onClick={() => seekRelative(-15)}
                >
                  <span className="flex items-center gap-0.5 text-[10px] font-mono">
                    <RotateCcw className="h-3.5 w-3.5" />
                    15
                  </span>
                </IconButton>
              )}

              <IconButton
                label={isPlaying ? "Pausar (Espaço)" : "Reproduzir (Espaço)"}
                variant="accent"
                size="md"
                onClick={togglePlay}
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 translate-x-0.5 fill-current" />
                )}
              </IconButton>

              {isSpokenFormat && (
                <IconButton
                  label="Avançar 30 segundos"
                  size="sm"
                  onClick={() => seekRelative(30)}
                >
                  <span className="flex items-center gap-0.5 text-[10px] font-mono">
                    30
                    <RotateCw className="h-3.5 w-3.5" />
                  </span>
                </IconButton>
              )}

              <IconButton label="Próxima" size="sm" onClick={nextTrack}>
                <SkipForward className="h-4 w-4 fill-current" />
              </IconButton>

              <IconButton
                label={`Repetir: ${repeatMode}`}
                active={repeatMode !== "off"}
                size="sm"
                onClick={cycleRepeat}
              >
                {repeatMode === "one" ? (
                  <Repeat1 className="h-4 w-4" />
                ) : (
                  <Repeat className="h-4 w-4" />
                )}
              </IconButton>
            </div>

            <div className="flex w-full max-w-xl items-center gap-2.5">
              <span className="w-10 text-right font-mono text-[11px] tabular-nums text-[#9CA4B8]">
                {formatDuration(currentTime)}
              </span>
              <ScrubSlider
                ariaLabel="Progresso da reprodução"
                value={currentTime}
                max={duration}
                showTimePreview
                step={5}
                onChange={requestSeek}
              />
              <span className="w-10 font-mono text-[11px] tabular-nums text-[#9CA4B8]">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Right: Video switch, Speed, Sleep Timer, Context panels & Volume */}
          <div className="flex flex-1 basis-[28%] items-center justify-end gap-1.5">
            {/* Live FL Studio Toolbar Mini-Scope (always visible while playing) */}
            <div className="flex items-center gap-1">
              <FlStudioMiniScope width={96} height={34} />
              <IconButton
                label="Abrir Visualizador FL Studio em tela cheia"
                size="sm"
                onClick={() => openNowPlaying("visualizer")}
              >
                <Activity className="h-4 w-4 text-[#9EFF3D]" />
              </IconButton>
            </div>

            {/* Switch to Video Clip button */}
            <button
              type="button"
              disabled={!hasVideo}
              onClick={toggleMediaMode}
              title={
                hasVideo
                  ? mediaMode === "video"
                    ? "Voltar para Áudio"
                    : "Alternar para Videoclipe"
                  : "Esta faixa não possui videoclipe"
              }
              className={[
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-all",
                !hasVideo
                  ? "cursor-not-allowed border-white/5 bg-white/[0.02] text-[#697288] opacity-45"
                  : mediaMode === "video"
                    ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200"
                    : "border-white/12 bg-white/[0.06] text-white hover:border-white/25 hover:bg-white/12",
              ].join(" ")}
            >
              <Film className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">
                {mediaMode === "video" ? "Áudio" : "Vídeo"}
              </span>
            </button>

            {/* Playback speed */}
            <button
              type="button"
              onClick={cyclePlaybackRate}
              title="Velocidade de reprodução"
              className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 font-mono text-xs tabular-nums text-[#F4F6FB] transition hover:border-white/25 hover:bg-white/10"
            >
              {playbackRate}x
            </button>

            {/* Sleep timer */}
            <button
              type="button"
              onClick={() => setSleepTimerOpen(true)}
              title="Temporizador de sono (Sleep Timer)"
              className={[
                "inline-flex items-center gap-1 rounded-full border px-2 py-1.5 text-xs transition",
                sleepRemainingSec !== null || sleepAtTrackEnd
                  ? "border-amber-300/35 bg-amber-400/15 text-amber-200"
                  : "border-transparent text-[#9CA4B8] hover:bg-white/8 hover:text-white",
              ].join(" ")}
            >
              <Moon className="h-3.5 w-3.5" />
              {sleepRemainingSec !== null && (
                <span className="font-mono text-[11px] tabular-nums">
                  {formatDuration(sleepRemainingSec)}
                </span>
              )}
              {sleepAtTrackEnd && (
                <span className="text-[10px]">Fim</span>
              )}
            </button>

            {/* Lyrics */}
            <IconButton
              label="Letras sincronizadas (L)"
              active={contextPanel === "lyrics"}
              size="sm"
              onClick={() => toggleContextPanel("lyrics")}
            >
              <Mic2 className="h-4 w-4" />
            </IconButton>

            {/* Chapters / Bookmarks */}
            <IconButton
              label="Capítulos e marcadores"
              active={contextPanel === "chapters"}
              size="sm"
              onClick={() => toggleContextPanel("chapters")}
            >
              <Bookmark className="h-4 w-4" />
            </IconButton>

            {/* Queue */}
            <IconButton
              label="Fila de reprodução (Q)"
              active={contextPanel === "queue"}
              size="sm"
              onClick={() => toggleContextPanel("queue")}
            >
              <ListMusic className="h-4 w-4" />
            </IconButton>

            {/* Volume */}
            <div className="ml-1 flex items-center gap-1.5">
              <IconButton
                label={isMuted ? "Ativar som (M)" : "Silenciar (M)"}
                size="sm"
                onClick={toggleMute}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </IconButton>
              <div className="w-20">
                <ScrubSlider
                  ariaLabel="Volume"
                  value={isMuted ? 0 : volume * 100}
                  max={100}
                  step={5}
                  onChange={(v) => setVolume(v / 100)}
                />
              </div>
            </div>

            <IconButton
              label="Expandir player em tela cheia"
              size="sm"
              onClick={() => openNowPlaying()}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>
      </footer>

      {/* Mobile Compact Mini-Player (above MobileNav) */}
      <div className="fixed inset-x-3 bottom-[66px] z-40 lg:hidden">
        <div
          role="button"
          tabIndex={0}
          onClick={() => openNowPlaying()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openNowPlaying();
            }
          }}
          className="glass-elevated relative flex items-center justify-between gap-3 overflow-hidden rounded-xl px-3 py-2"
        >
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverSrc}
              alt={track.title}
              className="h-10 w-10 shrink-0 rounded-md object-cover ring-1 ring-white/10"
            />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-white">
                {track.title}
              </p>
              <p className="truncate text-xs text-[#A1A1AA]">{track.creator.name}</p>
            </div>
          </div>

          <div
            className="flex shrink-0 items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <FlStudioMiniScope width={64} height={28} />
            <IconButton
              label={isPlaying ? "Pausar" : "Reproduzir"}
              variant="accent"
              size="sm"
              onClick={togglePlay}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-0.5 fill-current" />
              )}
            </IconButton>
            <IconButton
              label="Expandir player"
              size="sm"
              onClick={() => openNowPlaying()}
            >
              <ChevronUp className="h-4 w-4" />
            </IconButton>
          </div>

          {/* Thin progress indicator */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
            <div
              className="h-full bg-[#FA2D48]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    </>
  );
}
