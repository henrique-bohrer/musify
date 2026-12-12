"use client";

import { useMemo, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { FormatBadge, GlassPanel } from "@/components/design-system";
import { COLLECTIONS, getMediaByType } from "@/data/catalog";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { PlaybackRate } from "@/types/media";

const SPEEDS: PlaybackRate[] = [0.75, 1, 1.25, 1.5, 2];

export default function PodcastsPage() {
  const shows = useMemo(
    () => COLLECTIONS.filter((c) => c.type === "podcast_show"),
    []
  );
  const episodes = useMemo(() => getMediaByType("podcast_episode"), []);
  const [selectedShowId, setSelectedShowId] = useState<string | null>(null);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const progressByMediaId = usePlayerStore((s) => s.progressByMediaId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const seekRelative = usePlayerStore((s) => s.seekRelative);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);

  const visibleEpisodes = useMemo(
    () =>
      selectedShowId
        ? episodes.filter((e) => e.collectionId === selectedShowId)
        : episodes,
    [episodes, selectedShowId]
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <FormatBadge type="podcast_episode" />
          <h1 className="mt-2 font-display text-3xl font-bold text-white">
            Podcasts &amp; Episódios
          </h1>
          <p className="mt-1 text-sm text-[#9CA4B8]">
            Navegue por capítulos clicáveis, controle de velocidade (0.75x–2x) e saltos rápidos de -15s / +30s.
          </p>
        </div>

        {/* Speed + Quick Jump bar */}
        <GlassPanel variant="surface" className="flex flex-wrap items-center gap-2 px-3.5 py-2">
          <span className="text-xs text-[#9CA4B8]">Velocidade:</span>
          {SPEEDS.map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => setPlaybackRate(rate)}
              className={[
                "rounded-full px-2.5 py-1 font-mono text-xs transition",
                playbackRate === rate
                  ? "bg-white text-[#0B0D12] font-semibold"
                  : "bg-white/[0.05] text-[#9CA4B8] hover:text-white",
              ].join(" ")}
            >
              {rate}x
            </button>
          ))}
          <div className="ml-1 flex items-center gap-1 border-l border-white/10 pl-2">
            <button
              type="button"
              onClick={() => seekRelative(-15)}
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 font-mono text-xs text-white hover:bg-white/15"
            >
              <RotateCcw className="h-3 w-3" /> 15s
            </button>
            <button
              type="button"
              onClick={() => seekRelative(30)}
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 font-mono text-xs text-white hover:bg-white/15"
            >
              +30s <RotateCw className="h-3 w-3" />
            </button>
          </div>
        </GlassPanel>
      </header>

      {/* Programs selector */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {shows.map((show) => {
          const active = selectedShowId === show.id;
          return (
            <GlassPanel
              key={show.id}
              variant={active ? "elevated" : "surface"}
              interactive
              onClick={() => setSelectedShowId(active ? null : show.id)}
              className={[
                "flex items-center gap-4 p-4",
                active ? "ring-1 ring-[var(--ambient-primary)]" : "",
              ].join(" ")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveSafeMediaUrl(show.coverUrl)}
                alt={show.title}
                className="h-20 w-20 shrink-0 rounded-2xl object-cover"
              />
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#9CA4B8]">
                  {show.genre}
                </p>
                <h2 className="truncate font-display text-lg font-semibold text-white">
                  {show.title}
                </h2>
                <p className="mt-1 line-clamp-2 text-xs text-[#9CA4B8]">
                  {show.description}
                </p>
              </div>
            </GlassPanel>
          );
        })}
      </section>

      {/* Episodes with clickable chapters */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">
          Episódios ({visibleEpisodes.length})
        </h2>

        <div className="space-y-4">
          {visibleEpisodes.map((ep) => {
            const active = currentTrackId === ep.id;
            const savedPos = progressByMediaId[ep.id]?.positionSeconds ?? 0;
            const queueIds = visibleEpisodes.map((x) => x.id);

            return (
              <GlassPanel key={ep.id} variant="surface" className="p-5">
                <div className="flex flex-col gap-4 md:flex-row md:items-start">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolveSafeMediaUrl(ep.resolvedCoverUrl)}
                    alt={ep.title}
                    className="h-20 w-20 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-[#9CA4B8]">
                          {ep.collection.title} · {ep.creator.name}
                        </p>
                        <h3 className="font-display text-base font-semibold text-white">
                          {ep.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          active ? togglePlay() : playTrack(ep.id, { queueIds })
                        }
                        className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0B0D12] transition hover:bg-white/90"
                      >
                        {active && isPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5 fill-current" /> Pausar
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" />
                            {savedPos > 0
                              ? `Retomar (${formatDuration(savedPos)})`
                              : "Ouvir episódio"}
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-[#9CA4B8]">
                      {ep.description}
                    </p>

                    {/* Clickable Chapters */}
                    {ep.chapters.length > 0 && (
                      <div className="pt-2">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#697288]">
                            Capítulos clicáveis
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              playTrack(ep.id, { queueIds });
                              setContextPanel("chapters");
                            }}
                            className="text-[11px] text-[var(--ambient-primary)] hover:underline"
                          >
                            Abrir no painel lateral
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {ep.chapters.map((ch) => {
                            const isActiveChapter =
                              active &&
                              currentTime >= ch.startSeconds &&
                              (ch.endSeconds === undefined ||
                                currentTime < ch.endSeconds);
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() =>
                                  playTrack(ep.id, {
                                    queueIds,
                                    startAtSeconds: ch.startSeconds,
                                  })
                                }
                                className={[
                                  "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition",
                                  isActiveChapter
                                    ? "border-[var(--ambient-primary)] bg-white/12 text-white"
                                    : "border-white/8 bg-white/[0.03] text-[#9CA4B8] hover:border-white/20 hover:text-white",
                                ].join(" ")}
                              >
                                <span className="truncate">{ch.title}</span>
                                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ambient-primary)]">
                                  {formatDuration(ch.startSeconds)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      </section>
    </div>
  );
}
