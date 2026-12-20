"use client";

import { useMemo, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { FormatBadge, GlassPanel } from "@/components/design-system";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from "@/components/liquid-glass";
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
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <FormatBadge type="podcast_episode" />
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Podcasts
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Programas, episódios com capítulos e controle de velocidade.
          </p>
        </div>

        {/* Liquid Glass Speed Tabs + Jump Group */}
        <div className="flex flex-wrap items-center gap-3">
          <GlassTabs
            aria-label="Velocidade de reprodução"
            size="sm"
            value={String(playbackRate)}
            onValueChange={(next) => setPlaybackRate(Number(next) as PlaybackRate)}
            highlightClassName="bg-[#2a2a33]"
            options={SPEEDS.map((rate) => ({
              value: String(rate),
              label: `${rate}x`,
            }))}
          />

          <GlassButtonGroup
            size="sm"
            material="clear"
            tint={0.45}
            aria-label="Pular tempo"
          >
            <GlassButtonGroupItem
              reveal="-15s"
              aria-label="Retroceder 15 segundos"
              onClick={() => seekRelative(-15)}
            >
              <RotateCcw />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              reveal="+30s"
              aria-label="Avançar 30 segundos"
              onClick={() => seekRelative(30)}
            >
              <RotateCw />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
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
                active ? "ring-1 ring-[#FA2D48]/60" : "",
              ].join(" ")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveSafeMediaUrl(show.coverUrl)}
                alt={show.title}
                className="h-20 w-20 shrink-0 rounded-2xl object-cover"
              />
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#A1A1AA]">
                  {show.genre}
                </p>
                <h2 className="truncate font-display text-lg font-semibold text-white">
                  {show.title}
                </h2>
                <p className="mt-1 line-clamp-2 text-xs text-[#A1A1AA]">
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
                        <p className="text-xs text-[#A1A1AA]">
                          {ep.collection.title} · {ep.creator.name}
                        </p>
                        <h3 className="font-display text-base font-semibold text-white">
                          {ep.title}
                        </h3>
                      </div>
                      <GlassButton
                        size="sm"
                        material="tinted"
                        icon={
                          active && isPlaying ? (
                            <Pause className="fill-current" />
                          ) : (
                            <Play className="fill-current" />
                          )
                        }
                        iconPosition="start"
                        onClick={() =>
                          active ? togglePlay() : playTrack(ep.id, { queueIds })
                        }
                        className={
                          active
                            ? "bg-[#FA2D48] text-white"
                            : "bg-white text-[#111113]"
                        }
                      >
                        {active && isPlaying
                          ? "Pausar"
                          : savedPos > 0
                            ? `Retomar (${formatDuration(savedPos)})`
                            : "Ouvir episódio"}
                      </GlassButton>
                    </div>
                    <p className="text-xs leading-relaxed text-[#A1A1AA]">
                      {ep.description}
                    </p>

                    {/* Clickable Chapters */}
                    {ep.chapters.length > 0 && (
                      <div className="pt-2">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                            Capítulos clicáveis
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              playTrack(ep.id, { queueIds });
                              setContextPanel("chapters");
                            }}
                            className="text-[11px] font-medium text-[#FA2D48] hover:underline"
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
                                    ? "border-[#FA2D48]/50 bg-white/[0.1] text-white"
                                    : "border-white/[0.07] bg-white/[0.025] text-[#A1A1AA] hover:border-white/15 hover:text-white",
                                ].join(" ")}
                              >
                                <span className="truncate">{ch.title}</span>
                                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#FA2D48]">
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
