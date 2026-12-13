"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Film, Heart, ListPlus, Mic2, Pause, Play, Plus, Upload } from "lucide-react";
import { FormatBadge, GlassPanel, MediaCard } from "@/components/design-system";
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
  const [toast, setToast] = useState<string | null>(null);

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

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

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

        {/* Genre Pills + Import shortcut */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/import"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/35 bg-amber-400/15 px-3.5 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-400/25"
          >
            <Upload className="h-3.5 w-3.5" />
            Importar MP3/MP4
          </Link>
          {genres.map((genre) => (
            <button
              key={genre}
              type="button"
              onClick={() => {
                setSelectedGenre(genre);
                setSelectedAlbumId(null);
              }}
              className={[
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
                selectedGenre === genre && !selectedAlbumId
                  ? "border-white/30 bg-white text-[#0B0D12]"
                  : "border-white/12 bg-white/[0.04] text-[#9CA4B8] hover:border-white/25 hover:text-white",
              ].join(" ")}
            >
              {genre}
            </button>
          ))}
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className="rounded-xl border border-emerald-400/25 bg-emerald-400/12 px-4 py-2 text-xs text-emerald-200"
        >
          {toast}
        </div>
      )}

      {/* Albums Row */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Álbuns</h2>
          {selectedAlbumId && (
            <button
              type="button"
              onClick={() => setSelectedAlbumId(null)}
              className="text-xs text-[var(--ambient-primary)] hover:underline"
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
                onClick={() =>
                  setSelectedAlbumId(active ? null : album.id)
                }
                className={[
                  "flex items-center gap-4 p-4",
                  active ? "ring-1 ring-[var(--ambient-primary)]" : "",
                ].join(" ")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(album.coverUrl)}
                  alt={album.title}
                  className="h-20 w-20 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#9CA4B8]">
                    {album.genre}
                  </span>
                  <h3 className="truncate font-display text-base font-semibold text-white">
                    {album.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-[#9CA4B8]">
                    {album.description}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-[#697288]">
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
                className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-white/20"
              />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-white">
                  {artist.name}
                </p>
                <p className="line-clamp-1 text-xs text-[#9CA4B8]">{artist.bio}</p>
              </div>
            </GlassPanel>
          ))}
        </div>
      </section>

      {/* Interactive Tracklist */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-white">
          Faixas ({filteredMusic.length})
        </h2>
        <GlassPanel variant="surface" className="divide-y divide-white/8 overflow-hidden">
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
                  "flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-white/[0.05]",
                  active ? "bg-white/[0.08]" : "",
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
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white hover:text-[#0B0D12]"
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
                    <span className="font-mono text-[11px] text-[#697288]">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <p
                      className={[
                        "truncate font-display text-sm font-semibold",
                        active ? "text-[var(--ambient-primary)]" : "text-white",
                      ].join(" ")}
                    >
                      {track.title}
                    </p>
                    {track.videoUrl && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                        <Film className="h-2.5 w-2.5" />
                        Clipe
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[#9CA4B8]">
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
                    onClick={() => {
                      addToQueueNext(track.id);
                      notify(`"${track.title}" adicionada a seguir na fila.`);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[#9CA4B8] transition hover:border-white/25 hover:text-white"
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                    A seguir
                  </button>
                  <button
                    type="button"
                    title="Adicionar ao final da fila"
                    onClick={() => {
                      addToQueueEnd(track.id);
                      notify(`"${track.title}" adicionada ao final da fila.`);
                    }}
                    className="rounded-full p-1.5 text-[#9CA4B8] hover:bg-white/10 hover:text-white"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Ver letras"
                    onClick={() => {
                      playTrack(track.id, { queueIds });
                      setContextPanel("lyrics");
                    }}
                    className="rounded-full p-1.5 text-[#9CA4B8] hover:bg-white/10 hover:text-white"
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
                    "rounded-full p-1.5 transition",
                    liked
                      ? "text-[var(--ambient-primary)]"
                      : "text-[#9CA4B8] hover:text-white",
                  ].join(" ")}
                >
                  <Heart className={liked ? "h-4 w-4 fill-current" : "h-4 w-4"} />
                </button>

                <span className="w-11 text-right font-mono text-xs tabular-nums text-[#9CA4B8]">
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
