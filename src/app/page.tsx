"use client";

import Link from "next/link";
import { ArrowRight, Film, Maximize2, Mic2, Play, Sparkles } from "lucide-react";
import { FormatBadge, GlassPanel, MediaCard } from "@/components/design-system";
import { AudioVisualizer } from "@/components/player/AudioVisualizer";
import { ENRICHED_CATALOG } from "@/data/catalog";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

export default function HomePage() {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressByMediaId = usePlayerStore((s) => s.progressByMediaId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);
  const setLyricsFullscreen = usePlayerStore((s) => s.setLyricsFullscreen);
  const setMediaMode = usePlayerStore((s) => s.setMediaMode);

  const allItems = [...customItems, ...ENRICHED_CATALOG];
  const activeTrack =
    allItems.find((m) => m.id === currentTrackId) ?? ENRICHED_CATALOG[0]!;
  const featured = ENRICHED_CATALOG[0]!;
  const musicItems = allItems.filter((m) => m.type === "music");
  const podcastItems = allItems.filter((m) => m.type === "podcast_episode");
  const audiobookItems = allItems.filter((m) => m.type === "audiobook_chapter");

  // Continue listening sorted by lastPlayedAt
  const continueItems = Object.values(progressByMediaId)
    .filter((p) => !p.isCompleted && p.positionSeconds > 0)
    .sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt))
    .map((p) => ({
      progress: p,
      item: allItems.find((m) => m.id === p.mediaItemId),
    }))
    .filter((entry): entry is { progress: typeof entry.progress; item: NonNullable<typeof entry.item> } =>
      Boolean(entry.item)
    )
    .slice(0, 4);

  const handleCardPlay = (id: string, groupIds: string[]) => {
    if (currentTrackId === id) {
      togglePlay();
    } else {
      playTrack(id, { queueIds: groupIds });
    }
  };

  return (
    <div className="space-y-10">
      {/* Hero Showcase */}
      <GlassPanel
        variant="elevated"
        className="relative overflow-hidden p-6 md:p-8"
        style={{
          backgroundImage: `linear-gradient(125deg, ${featured.dominantColor}24 0%, rgba(18,21,30,0.88) 55%, ${featured.secondaryColor}22 100%)`,
        }}
      >
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolveSafeMediaUrl(featured.resolvedCoverUrl)}
            alt={featured.title}
            className="h-36 w-36 shrink-0 rounded-2xl object-cover shadow-2xl ring-1 ring-white/20 md:h-44 md:w-44"
          />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white">
                <Sparkles className="h-3.5 w-3.5 text-[var(--ambient-primary)]" />
                Destaque Editorial
              </span>
              <FormatBadge type="music" />
              <FormatBadge type="video" />
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white md:text-4xl">
              {featured.title}
            </h1>
            <p className="max-w-2xl text-sm text-[#9CA4B8]">
              {featured.creator.name} · {featured.collection.title} — {featured.description}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() =>
                  playTrack(featured.id, {
                    queueIds: musicItems.map((m) => m.id),
                  })
                }
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#0B0D12] shadow-lg transition hover:scale-[1.02] hover:bg-white/95"
              >
                <Play className="h-4 w-4 fill-current" />
                Ouvir agora
              </button>
              <button
                type="button"
                onClick={() => {
                  playTrack(featured.id, {
                    queueIds: musicItems.map((m) => m.id),
                  });
                  setMediaMode("video");
                }}
                className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/8 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/15"
              >
                <Film className="h-4 w-4 text-emerald-300" />
                Ver videoclipe
              </button>
              <button
                type="button"
                onClick={() => {
                  playTrack(featured.id, {
                    queueIds: musicItems.map((m) => m.id),
                  });
                  setContextPanel("lyrics");
                }}
                className="inline-flex items-center gap-2 rounded-full border border-white/12 px-4 py-2.5 text-sm font-medium text-[#F4F6FB] transition hover:bg-white/10"
              >
                <Mic2 className="h-4 w-4" />
                Letras
              </button>
            </div>
          </div>
        </div>
      </GlassPanel>

      {/* Palco Acústico: Visualizador em Tempo Real (Web Audio API + Canvas) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">
              Palco Acústico · {activeTrack.title}
            </h2>
            <p className="text-xs text-[#9CA4B8]">
              Reagindo em tempo real às frequências via Web Audio API (AnalyserNode)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLyricsFullscreen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/12"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Letras em Tela Cheia
            </button>
          </div>
        </div>
        <AudioVisualizer
          primaryColor={activeTrack.dominantColor}
          secondaryColor={activeTrack.secondaryColor}
          coverUrl={activeTrack.resolvedCoverUrl}
          trackTitle={activeTrack.title}
          height={210}
          showModeSwitcher
        />
      </section>

      {/* Continuar Ouvindo */}
      {continueItems.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-white">
                Continuar ouvindo
              </h2>
              <p className="text-xs text-[#9CA4B8]">
                Retome audiolivros e podcasts exatamente do segundo onde parou
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            {continueItems.map(({ item, progress }) => {
              const pct = Math.min(
                100,
                Math.round((progress.positionSeconds / item.durationSeconds) * 100)
              );
              return (
                <GlassPanel
                  key={item.id}
                  variant="surface"
                  interactive
                  onClick={() =>
                    playTrack(item.id, {
                      startAtSeconds: progress.positionSeconds,
                    })
                  }
                  className="flex items-center gap-3.5 p-3"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvePlayableClientUrl(item.resolvedCoverUrl)}
                    alt={item.title}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-sm font-semibold text-white">
                      {item.title}
                    </p>
                    <p className="truncate text-xs text-[#9CA4B8]">
                      Retomar de{" "}
                      <span className="font-mono text-white">
                        {formatDuration(progress.positionSeconds)}
                      </span>{" "}
                      · {progress.playbackRate}x
                    </p>
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/12">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: item.dominantColor,
                        }}
                      />
                    </div>
                  </div>
                </GlassPanel>
              );
            })}
          </div>
        </section>
      )}

      {/* Músicas */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-white">
            Músicas em alta
          </h2>
          <Link
            href="/music"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#9CA4B8] transition hover:text-white"
          >
            Ver tudo <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
          {musicItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isActive={currentTrackId === item.id}
              isPlaying={isPlaying}
              onPlay={(m) =>
                handleCardPlay(
                  m.id,
                  musicItems.map((x) => x.id)
                )
              }
            />
          ))}
        </div>
      </section>

      {/* Podcasts */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-white">
            Podcasts com capítulos
          </h2>
          <Link
            href="/podcasts"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#9CA4B8] transition hover:text-white"
          >
            Explorar programas <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
            />
          ))}
        </div>
      </section>

      {/* Audiolivros */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-white">
            Audiolivros imersivos
          </h2>
          <Link
            href="/audiobooks"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#9CA4B8] transition hover:text-white"
          >
            Ver estante <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
            />
          ))}
        </div>
      </section>
    </div>
  );
}
