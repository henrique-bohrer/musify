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
import { ScrubSlider } from "@/components/design-system";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
} from "@/components/liquid-glass";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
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

// Shared singleton reference to the active HTMLAudioElement so Web Audio Engine can connect once.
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

  const [sleepRemainingState, setSleepRemainingState] = useState<number | null>(
    null
  );
  const sleepRemainingSec = sleepTimerEndsAt !== null ? sleepRemainingState : null;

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

    const updateRemaining = () => {
      const remainingMs = sleepTimerEndsAt - Date.now();
      if (remainingMs <= 0) {
        setSleepRemainingState(0);
        setIsPlaying(false);
        setSleepTimerMinutes(null);
      } else {
        setSleepRemainingState(Math.ceil(remainingMs / 1000));
      }
    };

    const immediateId = window.setTimeout(updateRemaining, 0);
    const intervalId = window.setInterval(updateRemaining, 1000);
    return () => {
      window.clearTimeout(immediateId);
      window.clearInterval(intervalId);
    };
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

      {/* Desktop Floating Dock Player */}
      <footer
        aria-label="Player global de mídia"
        className="float-dock fixed inset-x-4 bottom-3 z-40 hidden h-[82px] rounded-2xl px-4 lg:block"
      >
        <div className="mx-auto flex h-full max-w-[1680px] items-center justify-between gap-5">
          {/* Left: Track identity + glass favorite */}
          <div className="flex min-w-0 flex-1 basis-[26%] items-center gap-3">
            <button
              type="button"
              onClick={() => openNowPlaying()}
              className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#1C1C20] ring-1 ring-white/10"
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
            <GlassButton
              size="sm"
              material="clear"
              tint={0.35}
              aria-label={isLiked ? "Remover dos favoritos" : "Adicionar aos favoritos"}
              onClick={() => toggleLike(track.id)}
              className="w-8 !px-0"
            >
              <Heart className={isLiked ? "fill-[#FA2D48] text-[#FA2D48]" : ""} />
            </GlassButton>
          </div>

          {/* Center: Liquid Glass Transport + Scrubber */}
          <div className="flex flex-1 basis-[40%] flex-col items-center gap-1.5">
            <div className="flex items-center gap-2.5">
              <GlassButtonGroup
                size="sm"
                material="clear"
                tint={0.35}
                aria-label="Controles anteriores"
              >
                <GlassButtonGroupItem
                  aria-label="Ordem aleatória"
                  title="Ordem aleatória"
                  onClick={toggleShuffle}
                  className={isShuffled ? "text-[#FA2D48]" : ""}
                >
                  <Shuffle />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  aria-label="Anterior"
                  title="Anterior"
                  onClick={prevTrack}
                >
                  <SkipBack className="fill-current" />
                </GlassButtonGroupItem>
                {isSpokenFormat && (
                  <GlassButtonGroupItem
                    aria-label="Retroceder 15 segundos"
                    title="Retroceder 15s"
                    onClick={() => seekRelative(-15)}
                  >
                    <RotateCcw />
                  </GlassButtonGroupItem>
                )}
              </GlassButtonGroup>

              <GlassButton
                size="sm"
                material="tinted"
                aria-label={isPlaying ? "Pausar (Espaço)" : "Reproduzir (Espaço)"}
                onClick={togglePlay}
                className="w-10 !px-0 bg-[#FA2D48] text-white"
              >
                {isPlaying ? (
                  <Pause className="fill-current" />
                ) : (
                  <Play className="translate-x-0.5 fill-current" />
                )}
              </GlassButton>

              <GlassButtonGroup
                size="sm"
                material="clear"
                tint={0.35}
                aria-label="Controles seguintes"
              >
                {isSpokenFormat && (
                  <GlassButtonGroupItem
                    aria-label="Avançar 30 segundos"
                    title="Avançar 30s"
                    onClick={() => seekRelative(30)}
                  >
                    <RotateCw />
                  </GlassButtonGroupItem>
                )}
                <GlassButtonGroupItem
                  aria-label="Próxima"
                  title="Próxima"
                  onClick={nextTrack}
                >
                  <SkipForward className="fill-current" />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  aria-label={`Repetir: ${repeatMode}`}
                  title={`Repetir: ${repeatMode}`}
                  onClick={cycleRepeat}
                  className={repeatMode !== "off" ? "text-[#FA2D48]" : ""}
                >
                  {repeatMode === "one" ? <Repeat1 /> : <Repeat />}
                </GlassButtonGroupItem>
              </GlassButtonGroup>
            </div>

            <div className="flex w-full max-w-xl items-center gap-2.5">
              <span className="w-10 text-right font-mono text-[11px] tabular-nums text-[#A1A1AA]">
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
              <span className="w-10 font-mono text-[11px] tabular-nums text-[#A1A1AA]">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Right: Live Mini-Scope, Liquid Glass Utility Group & Volume Lens */}
          <div className="flex flex-1 basis-[34%] items-center justify-end gap-2.5">
            <div className="hidden xl:block">
              <FlStudioMiniScope width={88} height={32} />
            </div>

            <GlassButtonGroup
              size="sm"
              material="clear"
              tint={0.35}
              aria-label="Opções do player"
            >
              <GlassButtonGroupItem
                aria-label="Abrir Visualizador em tela cheia"
                title="Visualizador"
                onClick={() => openNowPlaying("visualizer")}
                className="px-2 text-[#9EFF3D]"
              >
                <Activity />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label={
                  hasVideo
                    ? mediaMode === "video"
                      ? "Voltar para Áudio"
                      : "Alternar para Videoclipe"
                    : "Sem videoclipe disponível"
                }
                title={
                  hasVideo
                    ? mediaMode === "video"
                      ? "Voltar para Áudio"
                      : "Videoclipe"
                    : "Sem videoclipe"
                }
                disabled={!hasVideo}
                onClick={toggleMediaMode}
                className={
                  mediaMode === "video" ? "px-2 text-emerald-300" : "px-2"
                }
              >
                <Film />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label={`Velocidade de reprodução ${playbackRate}x`}
                title="Velocidade de reprodução"
                onClick={cyclePlaybackRate}
                className="px-2 font-mono text-[11px] tabular-nums"
              >
                {playbackRate}x
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label="Temporizador de sono"
                title="Sleep Timer"
                onClick={() => setSleepTimerOpen(true)}
                className={
                  sleepRemainingSec !== null || sleepAtTrackEnd
                    ? "px-2 text-amber-300"
                    : "px-2"
                }
              >
                <Moon />
                {sleepRemainingSec !== null && (
                  <span className="font-mono text-[10px] tabular-nums">
                    {formatDuration(sleepRemainingSec)}
                  </span>
                )}
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem
                aria-label="Letras sincronizadas (L)"
                title="Letras (L)"
                onClick={() => toggleContextPanel("lyrics")}
                className={contextPanel === "lyrics" ? "px-2 text-[#FA2D48]" : "px-2"}
              >
                <Mic2 />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label="Capítulos e marcadores"
                title="Capítulos"
                onClick={() => toggleContextPanel("chapters")}
                className={contextPanel === "chapters" ? "px-2 text-[#FA2D48]" : "px-2"}
              >
                <Bookmark />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label="Fila de reprodução (Q)"
                title="Fila (Q)"
                onClick={() => toggleContextPanel("queue")}
                className={contextPanel === "queue" ? "px-2 text-[#FA2D48]" : "px-2"}
              >
                <ListMusic />
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem
                aria-label="Expandir player em tela cheia"
                title="Tela cheia"
                onClick={() => openNowPlaying()}
                className="px-2"
              >
                <Maximize2 />
              </GlassButtonGroupItem>
            </GlassButtonGroup>

            {/* Volume with real Liquid Glass RangeSlider */}
            <div className="flex items-center gap-2">
              <GlassButton
                size="sm"
                material="clear"
                tint={0.35}
                aria-label={isMuted ? "Ativar som (M)" : "Silenciar (M)"}
                onClick={toggleMute}
                className="w-8 !px-0"
              >
                {isMuted || volume === 0 ? <VolumeX /> : <Volume2 />}
              </GlassButton>
              <div className="w-24 min-w-[96px] shrink-0">
                <RangeSlider
                  label=""
                  showValue={false}
                  size="sm"
                  color="#FA2D48"
                  lensScale={0.72}
                  value={isMuted ? 0 : Math.round(volume * 100)}
                  min={0}
                  max={100}
                  step={1}
                  onChange={(v) => setVolume(v / 100)}
                />
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile Floating Liquid Glass Mini-Player (above MobileNav) */}
      <div className="fixed inset-x-3 bottom-[76px] z-40 lg:hidden">
        <GlassCard
          tint={0.72}
          blur={8}
          role="button"
          tabIndex={0}
          onClick={() => openNowPlaying()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openNowPlaying();
            }
          }}
          className="relative flex cursor-pointer items-center justify-between gap-3 overflow-hidden rounded-2xl px-3 py-2"
        >
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverSrc}
              alt={track.title}
              className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/15"
            />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-white">
                {track.title}
              </p>
              <p className="truncate text-xs text-white/65">{track.creator.name}</p>
            </div>
          </div>

          <div
            className="flex shrink-0 items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <FlStudioMiniScope width={56} height={26} />
            <GlassButton
              size="sm"
              material="tinted"
              aria-label={isPlaying ? "Pausar" : "Reproduzir"}
              onClick={togglePlay}
              className="w-8 !px-0 bg-[#FA2D48] text-white"
            >
              {isPlaying ? (
                <Pause className="fill-current" />
              ) : (
                <Play className="translate-x-0.5 fill-current" />
              )}
            </GlassButton>
            <GlassButton
              size="sm"
              material="clear"
              tint={0.3}
              aria-label="Expandir player"
              onClick={() => openNowPlaying()}
              className="w-8 !px-0"
            >
              <ChevronUp />
            </GlassButton>
          </div>

          {/* Thin progress indicator */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
            <div
              className="h-full bg-[#FA2D48]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </GlassCard>
      </div>
    </>
  );
}
