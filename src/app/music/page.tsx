"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Film, Heart, ListPlus, Mic2, Pause, Play, Plus, Upload } from "lucide-react";
import { FormatBadge, GlassPanel, MediaCard } from "@/components/design-system";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { toast } from "@/components/liquid-glass/glass-toast";
import { COLLECTIONS, CREATORS, getMediaByType } from "@/data/catalog";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

export default function MusicPage() {
  const customItems = usePlayerStore((s) => s.customItems);
  const allMusic = useMemo(
    () => [
      ...customItems.filter((m) => m.type === "music"),
      ...getMediaByType("music"),
    ],
    [customItems]
  );
  const albums = useMemo(
    () => COLLECTIONS.filter((c) => c.type === "album" || c.type === "single"),
    []
  );
  const artists = useMemo(() => CREATORS.filter((c) => c.role === "artist"), []);
  const genres = useMemo(
    () => ["Todos", ...Array.from(new Set(allMusic.map((m) => m.genre)))],
    [allMusic]
  );

  const [selectedGenre, setSelectedGenre] = useState("Todos");
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const likedIds = usePlayerStore((s) => s.likedIds);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const addToQueueNext = usePlayerStore((s) => s.addToQueueNext);
  const addToQueueEnd = usePlayerStore((s) => s.addToQueueEnd);
  const toggleLike = usePlayerStore((s) => s.toggleLike);
  const openNowPlaying = usePlayerStore((s) => s.openNowPlaying);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);

  const filteredMusic = useMemo(() => {
    return allMusic.filter((item) => {
      const genreOk = selectedGenre === "Todos" || item.genre === selectedGenre;
      const albumOk = !selectedAlbumId || item.collectionId === selectedAlbumId;
      return genreOk && albumOk;
    });
  }, [allMusic, selectedGenre, selectedAlbumId]);

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <FormatBadge type="music" />
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Músicas &amp; Álbuns
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Álbuns, artistas, gêneros e suas faixas importadas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <GlassButton
            asChild
            size="md"
            material="tinted"
            icon={<Upload />}
            iconPosition="start"
            className="bg-[#FA2D48] text-white"
          >
            <Link href="/import">Importar mídia</Link>
          </GlassButton>
        </div>
      </header>

      {/* Genre Segmented Filter with travelling Liquid Glass Lens */}
      <div className="no-scrollbar overflow-x-auto pb-1">
        <GlassTabs
          aria-label="Filtrar por gênero"
          size="sm"
          value={selectedAlbumId ? null : selectedGenre}
          onValueChange={(next) => {
            setSelectedGenre(next);
            setSelectedAlbumId(null);
          }}
          highlightClassName="bg-[#2a2a33]"
          options={genres.map((genre) => ({ value: genre, label: genre }))}
        />
      </div>

      {/* Albums Row */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Álbuns</h2>
          {selectedAlbumId && (
            <button
              type="button"
              onClick={() => setSelectedAlbumId(null)}
              className="text-xs font-medium text-[#FA2D48] hover:underline"
            >
              Limpar filtro de álbum
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {albums.map((album) => {
            const active = selectedAlbumId === album.id;
            const tracks = allMusic.filter((m) => m.collectionId === album.id);
            return (
              <GlassPanel
                key={album.id}
                variant={active ? "elevated" : "surface"}
                interactive
                onClick={() => setSelectedAlbumId(active ? null : album.id)}
                className={[
                  "flex items-center gap-4 p-4",
                  active ? "ring-1 ring-[#FA2D48]/60" : "",
                ].join(" ")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(album.coverUrl)}
                  alt={album.title}
                  className="h-20 w-20 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                    {album.genre}
                  </span>
                  <h3 className="truncate font-display text-base font-semibold text-white">
                    {album.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-[#A1A1AA]">
                    {album.description}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-[#71717A]">
                    {tracks.length} faixas
                  </p>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      </section>

      {/* Artists Strip */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-white">Artistas</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {artists.map((artist) => (
            <GlassPanel
              key={artist.id}
              variant="subtle"
              className="flex items-center gap-3 p-3.5"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveSafeMediaUrl(artist.imageUrl)}
                alt={artist.name}
                className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-white/15"
              />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-white">
                  {artist.name}
                </p>
                <p className="line-clamp-1 text-xs text-[#A1A1AA]">{artist.bio}</p>
              </div>
            </GlassPanel>
          ))}
        </div>
      </section>

      {/* Interactive Tracklist */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-white">
            Faixas ({filteredMusic.length})
          </h2>
          {filteredMusic.length > 0 && (
            <GlassButton
              size="sm"
              material="tinted"
              icon={<Play className="fill-current" />}
              iconPosition="start"
              onClick={() => {
                const first = filteredMusic[0];
                if (first) {
                  playTrack(first.id, { queueIds: filteredMusic.map((m) => m.id) });
                }
              }}
              className="bg-white text-[#111113]"
            >
              Tocar tudo
            </GlassButton>
          )}
        </div>

        <GlassPanel variant="surface" className="divide-y divide-white/[0.06] overflow-hidden">
          {filteredMusic.map((track, idx) => {
            const active = currentTrackId === track.id;
            const liked = likedIds.includes(track.id);
            const queueIds = filteredMusic.map((m) => m.id);

            return (
              <div
                key={track.id}
                onClick={() => {
                  if (currentTrackId !== track.id) {
                    playTrack(track.id, { queueIds });
                  }
                  openNowPlaying();
                }}
                className={[
                  "group flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-white/[0.04]",
                  active ? "bg-white/[0.07]" : "",
                ].join(" ")}
              >
                <button
                  type="button"
                  aria-label={active && isPlaying ? `Pausar ${track.title}` : `Tocar ${track.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (active) {
                      togglePlay();
                    } else {
                      playTrack(track.id, { queueIds });
                    }
                  }}
                  className={[
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition",
                    active
                      ? "bg-[#FA2D48] text-white"
                      : "bg-white/[0.08] text-white hover:bg-white hover:text-[#111113]",
                  ].join(" ")}
                >
                  {active && isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                  )}
                </button>

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolvePlayableClientUrl(track.resolvedCoverUrl)}
                  alt={track.title}
                  className="h-11 w-11 shrink-0 rounded-lg object-cover"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-[#71717A]">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <p
                      className={[
                        "truncate font-display text-sm font-semibold",
                        active ? "text-[#FA2D48]" : "text-white",
                      ].join(" ")}
                    >
                      {track.title}
                    </p>
                    {track.videoUrl && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[#D4D4D8]">
                        <Film className="h-2.5 w-2.5" />
                        Clipe
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[#A1A1AA]">
                    {track.creator.name} · {track.collection.title}
                  </p>
                </div>

                <div
                  className="hidden items-center gap-1 sm:flex"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    title="Tocar a seguir na fila"
                    aria-label={`Tocar ${track.title} a seguir`}
                    onClick={() => {
                      addToQueueNext(track.id);
                      toast.success(`"${track.title}" adicionada a seguir na fila`);
                    }}
                    className="rounded-lg p-1.5 text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
                  >
                    <ListPlus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Adicionar ao final da fila"
                    aria-label={`Adicionar ${track.title} ao fim da fila`}
                    onClick={() => {
                      addToQueueEnd(track.id);
                      toast.success(`"${track.title}" adicionada ao final da fila`);
                    }}
                    className="rounded-lg p-1.5 text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Ver letras"
                    aria-label={`Ver letras de ${track.title}`}
                    onClick={() => {
                      playTrack(track.id, { queueIds });
                      setContextPanel("lyrics");
                    }}
                    className="rounded-lg p-1.5 text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
                  >
                    <Mic2 className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  aria-label="Favoritar"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLike(track.id);
                  }}
                  className={[
                    "rounded-lg p-1.5 transition",
                    liked
                      ? "text-[#FA2D48]"
                      : "text-[#A1A1AA] hover:text-white",
                  ].join(" ")}
                >
                  <Heart className={liked ? "h-4 w-4 fill-current" : "h-4 w-4"} />
                </button>

                <span className="w-11 text-right font-mono text-xs tabular-nums text-[#A1A1AA]">
                  {formatDuration(track.durationSeconds)}
                </span>
              </div>
            );
          })}
        </GlassPanel>
      </section>

      {/* Grid Quick Preview */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-white">
          Explorar em cards
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {filteredMusic.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isActive={currentTrackId === item.id}
              isPlaying={isPlaying}
              onPlay={(m) =>
                currentTrackId === m.id
                  ? togglePlay()
                  : playTrack(m.id, { queueIds: filteredMusic.map((x) => x.id) })
              }
              onSelect={(m) => {
                if (currentTrackId !== m.id) {
                  playTrack(m.id, { queueIds: filteredMusic.map((x) => x.id) });
                }
                openNowPlaying();
              }}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
