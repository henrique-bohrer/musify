"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  Film,
  Maximize2,
  Mic2,
  Pause,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { MediaCard, WaveformScrubber } from "@/components/design-system";
import { AudioVisualizer } from "@/components/player/AudioVisualizer";
import { CREATORS, ENRICHED_CATALOG } from "@/data/catalog";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

interface MoodStation {
  id: string;
  label: string;
  dotColor: string;
  trackIds: string[];
}

const STATIONS: MoodStation[] = [
  {
    id: "st-focus",
    label: "Foco Noturno",
    dotColor: "#FA2D48",
    trackIds: ["mus-01", "mus-02", "mus-05", "mus-04"],
  },
  {
    id: "st-mpb",
    label: "MPB Eletrônica",
    dotColor: "#E87A48",
    trackIds: ["mus-01", "mus-04", "mus-06"],
  },
  {
    id: "st-synth",
    label: "Synthwave",
    dotColor: "#38BDF8",
    trackIds: ["mus-02", "mus-05"],
  },
  {
    id: "st-jazz",
    label: "Maresia & Jazz",
    dotColor: "#14B8A6",
    trackIds: ["mus-03", "mus-06"],
  },
  {
    id: "st-clips",
    label: "Com Videoclipe",
    dotColor: "#FF5500",
    trackIds: ["mus-01", "mus-02", "mus-03"],
  },
  {
    id: "st-pod",
    label: "Podcasts Tech",
    dotColor: "#F59E0B",
    trackIds: ["pod-01", "pod-02", "pod-03", "pod-04"],
  },
  {
    id: "st-books",
    label: "Audiolivros",
    dotColor: "#A855F7",
    trackIds: ["book-01-ch1", "book-01-ch2", "book-02-ch1", "book-02-ch2"],
  },
];

export default function HomePage() {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const progressByMediaId = usePlayerStore((s) => s.progressByMediaId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const openNowPlaying = usePlayerStore((s) => s.openNowPlaying);
  const setLyricsFullscreen = usePlayerStore((s) => s.setLyricsFullscreen);
  const setMediaMode = usePlayerStore((s) => s.setMediaMode);

  const [showLiveVisualizer, setShowLiveVisualizer] = useState(false);

  const allItems = [...customItems, ...ENRICHED_CATALOG];
  const activeTrack =
    allItems.find((m) => m.id === currentTrackId) ?? ENRICHED_CATALOG[0]!;
  const musicItems = allItems.filter((m) => m.type === "music");
  const podcastItems = allItems.filter((m) => m.type === "podcast_episode");
  const audiobookItems = allItems.filter((m) => m.type === "audiobook_chapter");
  const artists = CREATORS.filter((c) => c.role === "artist");

  const featureA = ENRICHED_CATALOG[0]!;
  const featureB = ENRICHED_CATALOG[1]!;

  // Continue listening sorted by lastPlayedAt
  const continueItems = Object.values(progressByMediaId)
    .filter((p) => !p.isCompleted && p.positionSeconds > 0)
    .sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt))
    .map((p) => ({
      progress: p,
      item: allItems.find((m) => m.id === p.mediaItemId),
    }))
    .filter(
      (
        entry
      ): entry is {
        progress: typeof entry.progress;
        item: NonNullable<typeof entry.item>;
      } => Boolean(entry.item)
    )
    .slice(0, 4);

  const handleCardPlay = (id: string, groupIds: string[], openFull = false) => {
    if (currentTrackId === id) {
      if (openFull) {
        openNowPlaying();
      } else {
        togglePlay();
      }
    } else {
      playTrack(id, { queueIds: groupIds });
      if (openFull) openNowPlaying();
    }
  };

  return (
    <div className="space-y-10">
      {/* Apple Music style clean editorial page header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
          Novidades
        </h1>
        <div className="flex items-center gap-4 text-xs font-medium text-[#A1A1AA]">
          <Link href="/import" className="transition hover:text-white">
            Importar músicas
          </Link>
          <Link href="/spotify" className="transition hover:text-white">
            Conectar Spotify
          </Link>
        </div>
      </header>

      {/* Vagalume.FM inspired instant Mood Stations strip */}
      <section aria-label="Estações por clima" className="space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {STATIONS.map((station) => (
            <button
              key={station.id}
              type="button"
              onClick={() => {
                const first = station.trackIds[0];
                if (first) playTrack(first, { queueIds: station.trackIds });
              }}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#18181C] px-3.5 py-2 text-xs font-medium text-[#E4E4E7] transition hover:border-white/20 hover:bg-[#222227] hover:text-white"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: station.dotColor }}
              />
              <span>{station.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Apple Music inspired 2-column Editorial Feature Banners (kicker + title above artwork) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {[
          {
            kicker: "ÁLBUM EM DESTAQUE",
            item: featureA,
            subtitle: "MPB eletrônica e arranjos analógicos · inclui videoclipe",
          },
          {
            kicker: "ATUALIZAÇÃO EDITORIAL",
            item: featureB,
            subtitle: "Sintetizadores noturnos para foco profundo · inclui videoclipe",
          },
        ].map(({ kicker, item, subtitle }) => {
          const active = currentTrackId === item.id;
          return (
            <article
              key={item.id}
              onClick={() =>
                handleCardPlay(
                  item.id,
                  musicItems.map((m) => m.id),
                  true
                )
              }
              className="group cursor-pointer space-y-2.5"
            >
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A1A1AA]">
                  {kicker}
                </p>
                <h2 className="mt-0.5 font-display text-xl font-semibold text-[#F5F5F7]">
                  {item.title}
                </h2>
                <p className="text-sm text-[#A1A1AA]">
                  {item.creator.name} — {item.collection.title}
                </p>
              </div>

              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#1C1C20] ring-1 ring-white/[0.08]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(item.resolvedCoverUrl)}
                  alt={item.title}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-4">
                  <p className="line-clamp-1 text-xs text-white/85">{subtitle}</p>
                  <button
                    type="button"
                    aria-label={active && isPlaying ? `Pausar ${item.title}` : `Ouvir ${item.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCardPlay(
                        item.id,
                        musicItems.map((m) => m.id)
                      );
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FA2D48] text-white shadow-lg transition hover:scale-105"
                  >
                    {active && isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                    )}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* SoundCloud inspired Interactive Waveform Strip for Active Track */}
      <section className="rounded-xl border border-white/[0.08] bg-[#161619] p-5">
        <div className="flex flex-col gap-5 md:flex-row md:items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolvePlayableClientUrl(activeTrack.resolvedCoverUrl)}
            alt={activeTrack.title}
            className="h-24 w-24 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  aria-label={isPlaying ? "Pausar faixa atual" : "Tocar faixa atual"}
                  onClick={togglePlay}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FF5500] text-white transition hover:brightness-110"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                  )}
                </button>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#A1A1AA]">
                    {activeTrack.creator.name}
                  </p>
                  <h2 className="truncate font-display text-base font-semibold text-[#F5F5F7]">
                    {activeTrack.title}
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowLiveVisualizer((v) => !v)}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                    showLiveVisualizer
                      ? "border-white/25 bg-white/12 text-white"
                      : "border-white/[0.08] bg-[#111113] text-[#D4D4D8] hover:text-white",
                  ].join(" ")}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Visualizador
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsFullscreen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111113] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] transition hover:text-white"
                >
                  <Mic2 className="h-3.5 w-3.5" />
                  Letras
                </button>
                {activeTrack.videoUrl && (
                  <button
                    type="button"
                    onClick={() => setMediaMode("video")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111113] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] transition hover:text-white"
                  >
                    <Film className="h-3.5 w-3.5 text-[#FF5500]" />
                    Videoclipe
                  </button>
                )}
              </div>
            </div>

            {/* Interactive SoundCloud-style vertical waveform */}
            <div className="space-y-1">
              <WaveformScrubber
                seed={activeTrack.id}
                currentTime={currentTime}
                duration={duration}
                isPlaying={isPlaying}
                accentColor="#FF5500"
                onSeek={requestSeek}
              />
              <div className="flex justify-between font-mono text-[11px] tabular-nums text-[#71717A]">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(duration)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Expandable Real-Time Audio Visualizer */}
        {showLiveVisualizer && (
          <div className="mt-4 border-t border-white/[0.08] pt-4">
            <AudioVisualizer
              primaryColor={activeTrack.dominantColor}
              secondaryColor={activeTrack.secondaryColor}
              coverUrl={activeTrack.resolvedCoverUrl}
              trackTitle={activeTrack.title}
              height={190}
              showModeSwitcher
            />
          </div>
        )}
      </section>

      {/* Apple Music inspired Dense Multi-Column Track List ("Músicas em alta") */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <Link
            href="/music"
            className="group inline-flex items-center gap-1 font-display text-lg font-bold text-[#F5F5F7]"
          >
            <span>Músicas em alta</span>
            <ChevronRight className="h-4 w-4 text-[#71717A] transition group-hover:translate-x-0.5 group-hover:text-white" />
          </Link>
          <button
            type="button"
            onClick={() => setLyricsFullscreen(true)}
            className="inline-flex items-center gap-1 text-xs text-[#A1A1AA] transition hover:text-white"
          >
            <Maximize2 className="h-3 w-3" />
            Tela cheia de letras
          </button>
        </div>

        <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2 xl:grid-cols-3">
          {musicItems.slice(0, 9).map((item) => {
            const active = currentTrackId === item.id;
            return (
              <div
                key={item.id}
                onClick={() =>
                  handleCardPlay(
                    item.id,
                    musicItems.map((m) => m.id),
                    true
                  )
                }
                className="group flex cursor-pointer items-center gap-3 border-t border-white/[0.07] py-2.5 transition hover:bg-white/[0.03] px-1.5 rounded-md"
              >
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#1C1C20]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvePlayableClientUrl(item.resolvedCoverUrl)}
                    alt={item.title}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={[
                      "absolute inset-0 flex items-center justify-center bg-black/50 transition",
                      active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                    ].join(" ")}
                  >
                    {active && isPlaying ? (
                      <Pause className="h-4 w-4 fill-white text-white" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-0.5 fill-white text-white" />
                    )}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className={[
                      "truncate text-[13px] font-medium",
                      active ? "text-[#FA2D48]" : "text-[#F5F5F7]",
                    ].join(" ")}
                  >
                    {item.title}
                  </p>
                  <p className="truncate text-xs text-[#A1A1AA]">
                    {item.creator.name} · {item.collection.title}
                  </p>
                </div>

                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#71717A]">
                  {formatDuration(item.durationSeconds)}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Continuar Ouvindo */}
      {continueItems.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-lg font-bold text-[#F5F5F7]">
            Continuar ouvindo
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {continueItems.map(({ item, progress }) => {
              const pct = Math.min(
                100,
                Math.round((progress.positionSeconds / item.durationSeconds) * 100)
              );
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    playTrack(item.id, {
                      startAtSeconds: progress.positionSeconds,
                    })
                  }
                  className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-[#161619] p-2.5 text-left transition hover:bg-[#1E1E22]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvePlayableClientUrl(item.resolvedCoverUrl)}
                    alt={item.title}
                    className="h-12 w-12 shrink-0 rounded-md object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-[#F5F5F7]">
                      {item.title}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#A1A1AA]">
                      {formatDuration(progress.positionSeconds)} · {progress.playbackRate}x
                    </p>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full bg-[#FF5500]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Podcasts Frameless Shelf */}
      <section className="space-y-4">
        <Link
          href="/podcasts"
          className="group inline-flex items-center gap-1 font-display text-lg font-bold text-[#F5F5F7]"
        >
          <span>Podcasts</span>
          <ChevronRight className="h-4 w-4 text-[#71717A] transition group-hover:translate-x-0.5 group-hover:text-white" />
        </Link>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {podcastItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isActive={currentTrackId === item.id}
              isPlaying={isPlaying}
              progressSeconds={progressByMediaId[item.id]?.positionSeconds}
              onPlay={(m) =>
                handleCardPlay(
                  m.id,
                  podcastItems.map((x) => x.id)
                )
              }
              onSelect={(m) =>
                handleCardPlay(
                  m.id,
                  podcastItems.map((x) => x.id),
                  true
                )
              }
            />
          ))}
        </div>
      </section>

      {/* Audiobooks Frameless Shelf */}
      <section className="space-y-4">
        <Link
          href="/audiobooks"
          className="group inline-flex items-center gap-1 font-display text-lg font-bold text-[#F5F5F7]"
        >
          <span>Audiolivros</span>
          <ChevronRight className="h-4 w-4 text-[#71717A] transition group-hover:translate-x-0.5 group-hover:text-white" />
        </Link>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {audiobookItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isActive={currentTrackId === item.id}
              isPlaying={isPlaying}
              progressSeconds={progressByMediaId[item.id]?.positionSeconds}
              onPlay={(m) =>
                handleCardPlay(
                  m.id,
                  audiobookItems.map((x) => x.id)
                )
              }
              onSelect={(m) =>
                handleCardPlay(
                  m.id,
                  audiobookItems.map((x) => x.id),
                  true
                )
              }
            />
          ))}
        </div>
      </section>

      {/* Apple Music Circular Artists Strip */}
      <section className="space-y-4 border-t border-white/[0.07] pt-6">
        <h2 className="font-display text-lg font-bold text-[#F5F5F7]">Artistas</h2>
        <div className="grid grid-cols-3 gap-6 sm:grid-cols-4 md:grid-cols-6">
          {artists.map((artist) => {
            const artistTracks = musicItems.filter((m) => m.creatorId === artist.id);
            return (
              <button
                key={artist.id}
                type="button"
                onClick={() => {
                  const first = artistTracks[0];
                  if (first) {
                    playTrack(first.id, {
                      queueIds: artistTracks.map((t) => t.id),
                    });
                  }
                }}
                className="group flex flex-col items-center gap-2.5 text-center"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(artist.imageUrl)}
                  alt={artist.name}
                  className="aspect-square w-full max-w-[132px] rounded-full object-cover ring-1 ring-white/10 transition duration-300 group-hover:brightness-90"
                />
                <span className="truncate text-xs font-medium text-[#F5F5F7] group-hover:text-[#FA2D48]">
                  {artist.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
