"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Headphones,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  X,
} from "lucide-react";
import { ScrubSlider } from "@/components/design-system";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from "@/components/liquid-glass";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { webAudioEngine } from "@/lib/audio/webAudioEngine";
import { isPlayableClientMediaUrl } from "@/lib/media/localMediaDb";
import { formatDuration } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

/**
 * Synchronized Audio <-> Video Clip Switcher.
 * - Captures exact timestamp on switch so playback continues on the same millisecond.
 * - Supports Docked mode, Theater mode, Native Fullscreen API, and Picture-in-Picture (PiP).
 */
export function VideoSwitchPlayer() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const didSyncInitialTimeRef = useRef(false);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const mediaMode = usePlayerStore((s) => s.mediaMode);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const seekRequest = usePlayerStore((s) => s.seekRequest);

  const setMediaMode = usePlayerStore((s) => s.setMediaMode);
  const setCurrentTime = usePlayerStore((s) => s.setCurrentTime);
  const setDuration = usePlayerStore((s) => s.setDuration);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const clearSeekRequest = usePlayerStore((s) => s.clearSeekRequest);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const saveProgress = usePlayerStore((s) => s.saveProgress);

  const [isTheater, setIsTheater] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPiPActive, setIsPiPActive] = useState(false);
  const pipSupported = useSyncExternalStore(
    () => () => {},
    () =>
      typeof document !== "undefined" &&
      "pictureInPictureEnabled" in document &&
      Boolean(document.pictureInPictureEnabled),
    () => false
  );

  const customItems = usePlayerStore((s) => s.customItems);
  const track = useMemo(
    () =>
      customItems.find((m) => m.id === currentTrackId) ??
      getMediaById(currentTrackId) ??
      ENRICHED_CATALOG[0]!,
    [currentTrackId, customItems]
  );
  const hasSafeVideo = Boolean(
    track.videoUrl && isPlayableClientMediaUrl(track.videoUrl)
  );
  const isVisible = mediaMode === "video" && hasSafeVideo;

  // Track native fullscreen & PiP exit events
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    const video = videoRef.current;
    const onLeavePiP = () => setIsPiPActive(false);

    document.addEventListener("fullscreenchange", onFsChange);
    video?.addEventListener("leavepictureinpicture", onLeavePiP);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      video?.removeEventListener("leavepictureinpicture", onLeavePiP);
    };
  }, [isVisible]);

  // Reset initial sync flag when track or visibility changes
  useEffect(() => {
    didSyncInitialTimeRef.current = false;
  }, [track.id, isVisible]);

  // Synchronize volume & playbackRate with HTMLVideoElement
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVisible) return;
    video.volume = isMuted ? 0 : volume;
    video.muted = isMuted;
    video.playbackRate = playbackRate;
  }, [volume, isMuted, playbackRate, isVisible]);

  // Sync play/pause state with HTMLVideoElement
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVisible) return;

    if (isPlaying) {
      webAudioEngine.connectElement(video);
      void webAudioEngine.resume();
      video.play().catch(() => {
        setIsPlaying(false);
      });
    } else if (!video.paused) {
      video.pause();
    }
  }, [isPlaying, isVisible, setIsPlaying]);

  // Apply external seek requests (scrubber / lyrics / keyboard arrows) to <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVisible || !seekRequest) return;
    try {
      video.currentTime = seekRequest.time;
    } catch {
      // Ignore if metadata not ready
    }
    clearSeekRequest();
  }, [seekRequest, isVisible, clearSeekRequest]);

  // Switch seamlessly back to Audio preserving the exact timestamp
  const switchBackToAudio = () => {
    const video = videoRef.current;
    const exactTime = video ? video.currentTime : currentTime;
    if (document.pictureInPictureElement === video) {
      document.exitPictureInPicture().catch(() => {});
    }
    if (document.fullscreenElement === containerRef.current) {
      document.exitFullscreen().catch(() => {});
    }
    requestSeek(exactTime);
    setMediaMode("audio");
  };

  const toggleFullscreen = async () => {
    const container = containerRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement === container) {
        await document.exitFullscreen();
      } else {
        await container.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial gracefully
    }
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
        setIsPiPActive(false);
      } else {
        await video.requestPictureInPicture();
        setIsPiPActive(true);
      }
    } catch {
      // Ignore PiP denial gracefully
    }
  };

  return (
    <AnimatePresence>
      {isVisible && track.videoUrl && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 320, damping: 30 }}
          className={
            isTheater
              ? "fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4 backdrop-blur-xl md:p-8"
              : "fixed bottom-[104px] right-4 z-40 w-[calc(100%-32px)] max-w-[520px]"
          }
        >
          <div
            ref={containerRef}
            className={[
              "glass-elevated flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0B0D12]",
              isTheater ? "w-full max-w-5xl" : "w-full shadow-2xl",
            ].join(" ")}
          >
            {/* Header bar */}
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-white">
                  {track.title}
                </p>
                <p className="truncate text-[11px] text-[#A1A1AA]">
                  {track.creator.name} · Videoclipe
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <GlassButton
                  size="sm"
                  material="clear"
                  tint={0.35}
                  icon={<Headphones />}
                  iconPosition="start"
                  onClick={switchBackToAudio}
                >
                  Áudio
                </GlassButton>
                <GlassButtonGroup
                  size="sm"
                  material="clear"
                  tint={0.35}
                  aria-label="Controles do vídeo"
                >
                  <GlassButtonGroupItem
                    aria-label={isTheater ? "Sair do modo teatro" : "Modo teatro"}
                    title={isTheater ? "Sair do modo teatro" : "Modo teatro"}
                    onClick={() => setIsTheater((v) => !v)}
                    className={isTheater ? "px-2 text-[#FA2D48]" : "px-2"}
                  >
                    <RectangleHorizontal />
                  </GlassButtonGroupItem>
                  {pipSupported && (
                    <GlassButtonGroupItem
                      aria-label="Picture-in-Picture (PiP)"
                      title="PiP"
                      onClick={togglePiP}
                      className={isPiPActive ? "px-2 text-[#FA2D48]" : "px-2"}
                    >
                      <PictureInPicture2 />
                    </GlassButtonGroupItem>
                  )}
                  <GlassButtonGroupItem
                    aria-label={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
                    title={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
                    onClick={toggleFullscreen}
                    className="px-2"
                  >
                    {isFullscreen ? <Minimize /> : <Maximize />}
                  </GlassButtonGroupItem>
                  <GlassButtonGroupSeparator />
                  <GlassButtonGroupItem
                    aria-label="Fechar vídeo e continuar no áudio"
                    title="Fechar"
                    onClick={switchBackToAudio}
                    className="px-2"
                  >
                    <X />
                  </GlassButtonGroupItem>
                </GlassButtonGroup>
              </div>
            </div>

            {/* Video viewport */}
            <div className="relative aspect-video w-full bg-black">
              <video
                ref={videoRef}
                src={track.videoUrl}
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget;
                  if (Number.isFinite(vid.duration) && vid.duration > 0) {
                    setDuration(vid.duration);
                  }
                  if (!didSyncInitialTimeRef.current) {
                    didSyncInitialTimeRef.current = true;
                    const targetTime = usePlayerStore.getState().currentTime;
                    if (targetTime > 0 && targetTime < vid.duration) {
                      vid.currentTime = targetTime;
                    }
                    vid.volume = isMuted ? 0 : volume;
                    vid.muted = isMuted;
                    vid.playbackRate = playbackRate;
                    if (usePlayerStore.getState().isPlaying) {
                      vid.play().catch(() => {});
                    }
                  }
                }}
                onTimeUpdate={(e) => {
                  setCurrentTime(e.currentTarget.currentTime);
                }}
                onEnded={() => {
                  saveProgress(track.id, duration, true);
                  nextTrack();
                }}
                onClick={togglePlay}
                className="h-full w-full cursor-pointer object-contain"
              />
            </div>

            {/* Quick playback bar inside Video Player */}
            <div className="flex items-center gap-3 bg-[#131317]/95 px-4 py-2.5">
              <GlassButton
                size="sm"
                material="tinted"
                aria-label={isPlaying ? "Pausar vídeo" : "Reproduzir vídeo"}
                onClick={togglePlay}
                className="w-8 !px-0 bg-[#FA2D48] text-white"
              >
                {isPlaying ? (
                  <Pause className="fill-current" />
                ) : (
                  <Play className="translate-x-0.5 fill-current" />
                )}
              </GlassButton>
              <span className="w-10 text-right font-mono text-[11px] tabular-nums text-[#9CA4B8]">
                {formatDuration(currentTime)}
              </span>
              <ScrubSlider
                ariaLabel="Progresso do videoclipe"
                value={currentTime}
                max={duration}
                showTimePreview
                onChange={(t) => {
                  if (videoRef.current) videoRef.current.currentTime = t;
                  setCurrentTime(t);
                }}
              />
              <span className="w-10 font-mono text-[11px] tabular-nums text-[#9CA4B8]">
                {formatDuration(duration)}
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
