"use client";

import { useState } from "react";
import { Bookmark, Heart, ListMusic, Play, Plus, Trash2 } from "lucide-react";
import { GlassPanel, MediaCard } from "@/components/design-system";
import { ENRICHED_CATALOG } from "@/data/catalog";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { playlistCreateSchema } from "@/lib/validators/schemas";
import { usePlayerStore } from "@/store/usePlayerStore";

type LibraryTab = "playlists" | "favorites" | "bookmarks";

export default function LibraryPage() {
  const [tab, setTab] = useState<LibraryTab>("playlists");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playlists = usePlayerStore((s) => s.playlists);
  const likedIds = usePlayerStore((s) => s.likedIds);
  const bookmarks = usePlayerStore((s) => s.bookmarks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const openNowPlaying = usePlayerStore((s) => s.openNowPlaying);
  const createPlaylist = usePlayerStore((s) => s.createPlaylist);
  const addTrackToPlaylist = usePlayerStore((s) => s.addTrackToPlaylist);
  const removeTrackFromPlaylist = usePlayerStore((s) => s.removeTrackFromPlaylist);
  const removeBookmark = usePlayerStore((s) => s.removeBookmark);

  const allItems = [...customItems, ...ENRICHED_CATALOG];
  const lookupItem = (id: string) => allItems.find((m) => m.id === id);

  const favoriteItems = likedIds
    .map((id) => lookupItem(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = playlistCreateSchema.safeParse({ title, description });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Dados inválidos.");
      return;
    }
    createPlaylist(parsed.data.title, parsed.data.description, [currentTrackId]);
    setTitle("");
    setDescription("");
    setFormError(null);
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">
            Sua Biblioteca
          </h1>
          <p className="mt-1 text-sm text-[#9CA4B8]">
            Gerencie playlists personalizadas, faixas favoritas e marcadores de audiolivros/podcasts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "playlists", label: `Playlists (${playlists.length})`, icon: ListMusic },
              { id: "favorites", label: `Favoritos (${favoriteItems.length})`, icon: Heart },
              { id: "bookmarks", label: `Marcadores (${bookmarks.length})`, icon: Bookmark },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={[
                "inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition",
                tab === id
                  ? "border-white/30 bg-white text-[#0B0D12]"
                  : "border-white/12 bg-white/[0.04] text-[#9CA4B8] hover:text-white",
              ].join(" ")}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {tab === "playlists" && (
        <div className="space-y-6">
          {/* Create Playlist Form (Zod validated + sanitized) */}
          <GlassPanel variant="surface" className="p-5">
            <h2 className="font-display text-base font-semibold text-white">
              Criar nova playlist
            </h2>
            <form
              onSubmit={handleCreatePlaylist}
              className="mt-3 flex flex-col gap-3 md:flex-row"
            >
              <input
                type="text"
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Nome da playlist..."
                className="flex-1 rounded-xl border border-white/12 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder:text-[#697288] focus:border-white/30 focus:outline-none"
              />
              <input
                type="text"
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descrição opcional..."
                className="flex-1 rounded-xl border border-white/12 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder:text-[#697288] focus:border-white/30 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-[#0B0D12] transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Criar playlist
              </button>
            </form>
            {formError && (
              <p className="mt-2 text-xs text-rose-300" role="alert">
                {formError}
              </p>
            )}
          </GlassPanel>

          {/* Playlists Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {playlists.map((pl) => {
              const items = pl.itemIds
                .map((id) => lookupItem(id))
                .filter((m): m is NonNullable<typeof m> => Boolean(m));
              return (
                <GlassPanel key={pl.id} variant="surface" className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolveSafeMediaUrl(pl.coverUrl)}
                        alt={pl.title}
                        className="h-16 w-16 shrink-0 rounded-xl object-cover"
                      />
                      <div>
                        <h3 className="font-display text-lg font-semibold text-white">
                          {pl.title}
                        </h3>
                        <p className="text-xs text-[#9CA4B8]">{pl.description}</p>
                        <p className="mt-1 font-mono text-[11px] text-[#697288]">
                          {items.length} item(ns)
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={items.length === 0}
                      onClick={() => {
                        const first = items[0];
                        if (first) playTrack(first.id, { queueIds: pl.itemIds });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0B0D12] disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Tocar
                    </button>
                  </div>

                  {/* Playlist Tracks */}
                  <ul className="mt-4 divide-y divide-white/8 border-t border-white/8 pt-2">
                    {items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            playTrack(item.id, { queueIds: pl.itemIds });
                            openNowPlaying();
                          }}
                          className="truncate text-left text-[#F4F6FB] hover:text-[var(--ambient-primary)]"
                        >
                          {item.title}{" "}
                          <span className="text-[#697288]">· {item.creator.name}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Remover ${item.title} da playlist`}
                          onClick={() => removeTrackFromPlaylist(pl.id, item.id)}
                          className="rounded p-1 text-[#697288] hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  {/* Quick add selector */}
                  <div className="mt-3 flex items-center gap-2 border-t border-white/8 pt-3">
                    <select
                      aria-label={`Adicionar faixa em ${pl.title}`}
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          addTrackToPlaylist(pl.id, e.target.value);
                          e.target.value = "";
                        }
                      }}
                      className="w-full rounded-lg border border-white/10 bg-[#12151E] px-3 py-1.5 text-xs text-[#F4F6FB] focus:outline-none"
                    >
                      <option value="">+ Adicionar item do catálogo...</option>
                      {allItems.filter((m) => !pl.itemIds.includes(m.id)).map(
                        (m) => (
                          <option key={m.id} value={m.id}>
                            {m.title} — {m.creator.name}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                </GlassPanel>
              );
            })}
          </div>
        </div>
      )}

      {tab === "favorites" && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {favoriteItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isActive={currentTrackId === item.id}
              isPlaying={isPlaying}
              onPlay={(m) =>
                currentTrackId === m.id
                  ? togglePlay()
                  : playTrack(m.id, { queueIds: favoriteItems.map((x) => x.id) })
              }
              onSelect={(m) => {
                if (currentTrackId !== m.id) {
                  playTrack(m.id, { queueIds: favoriteItems.map((x) => x.id) });
                }
                openNowPlaying();
              }}
            />
          ))}
        </div>
      )}

      {tab === "bookmarks" && (
        <div className="space-y-3">
          {bookmarks.length === 0 ? (
            <GlassPanel variant="surface" className="p-8 text-center text-sm text-[#9CA4B8]">
              Nenhum marcador salvo ainda. Abra um audiolivro ou podcast para criar marcadores.
            </GlassPanel>
          ) : (
            bookmarks.map((bm) => {
              const item = lookupItem(bm.mediaItemId);
              if (!item) return null;
              return (
                <GlassPanel
                  key={bm.id}
                  variant="surface"
                  className="flex items-center justify-between gap-4 p-4"
                >
                  <button
                    type="button"
                    onClick={() =>
                      playTrack(item.id, { startAtSeconds: bm.timestampSeconds })
                    }
                    className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={resolvePlayableClientUrl(item.resolvedCoverUrl)}
                      alt={item.title}
                      className="h-12 w-12 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-white">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#F4F6FB]">
                        <span className="mr-2 font-mono text-[var(--ambient-primary)]">
                          {formatDuration(bm.timestampSeconds)}
                        </span>
                        {bm.note}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="Excluir marcador"
                    onClick={() => removeBookmark(bm.id)}
                    className="rounded-lg p-2 text-[#697288] hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </GlassPanel>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
