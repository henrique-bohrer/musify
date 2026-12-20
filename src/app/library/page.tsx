"use client";

import { useState } from "react";
import { Bookmark, Heart, ListMusic, Play, Plus, Trash2 } from "lucide-react";
import { GlassPanel, MediaCard } from "@/components/design-system";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { toast } from "@/components/liquid-glass/glass-toast";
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
    toast.success(`Playlist "${parsed.data.title}" criada`);
    setTitle("");
    setDescription("");
    setFormError(null);
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Sua Biblioteca
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Playlists personalizadas, faixas favoritas e marcadores de audiolivros e podcasts.
          </p>
        </div>

        <GlassTabs<LibraryTab>
          aria-label="Seções da biblioteca"
          size="md"
          value={tab}
          onValueChange={setTab}
          highlightClassName="bg-[#2a2a33]"
          options={[
            {
              value: "playlists",
              label: `Playlists (${playlists.length})`,
              icon: <ListMusic />,
            },
            {
              value: "favorites",
              label: `Favoritos (${favoriteItems.length})`,
              icon: <Heart />,
            },
            {
              value: "bookmarks",
              label: `Marcadores (${bookmarks.length})`,
              icon: <Bookmark />,
            },
          ]}
        />
      </header>

      {tab === "playlists" && (
        <div className="space-y-6">
          {/* Create Playlist Form (40px md row) */}
          <GlassPanel variant="surface" className="p-5">
            <h2 className="font-display text-base font-semibold text-white">
              Criar nova playlist
            </h2>
            <form
              onSubmit={handleCreatePlaylist}
              className="mt-3 flex flex-col gap-3 md:flex-row md:items-center"
            >
              <GlassInput
                size="md"
                maxLength={100}
                value={title}
                onValueChange={(next) => {
                  setTitle(next);
                  if (formError) setFormError(null);
                }}
                clearLabel="Limpar nome"
                placeholder="Nome da playlist..."
                material="tinted"
                className="w-full flex-1 bg-[#1b1b20] text-white"
              />
              <GlassInput
                size="md"
                maxLength={300}
                value={description}
                onValueChange={setDescription}
                clearLabel="Limpar descrição"
                placeholder="Descrição opcional..."
                material="tinted"
                className="w-full flex-1 bg-[#1b1b20] text-white"
              />
              <GlassButton
                type="submit"
                size="md"
                material="tinted"
                icon={<Plus />}
                iconPosition="start"
                className="bg-[#FA2D48] text-white"
              >
                Criar playlist
              </GlassButton>
            </form>
            {formError && (
              <p className="mt-2.5 text-xs text-rose-300" role="alert">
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
              const addableItems = allItems.filter(
                (m) => !pl.itemIds.includes(m.id)
              );

              return (
                <GlassPanel key={pl.id} variant="surface" className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolveSafeMediaUrl(pl.coverUrl)}
                        alt={pl.title}
                        className="h-16 w-16 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                      />
                      <div>
                        <h3 className="font-display text-lg font-semibold text-white">
                          {pl.title}
                        </h3>
                        <p className="text-xs text-[#A1A1AA]">{pl.description}</p>
                        <p className="mt-1 font-mono text-[11px] text-[#71717A]">
                          {items.length} item(ns)
                        </p>
                      </div>
                    </div>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      disabled={items.length === 0}
                      icon={<Play className="fill-current" />}
                      iconPosition="start"
                      onClick={() => {
                        const first = items[0];
                        if (first) playTrack(first.id, { queueIds: pl.itemIds });
                      }}
                      className="bg-white text-[#111113]"
                    >
                      Tocar
                    </GlassButton>
                  </div>

                  {/* Playlist Tracks */}
                  <ul className="mt-4 divide-y divide-white/[0.06] border-t border-white/[0.07] pt-2">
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
                          className="truncate text-left text-[#F4F6FB] hover:text-[#FA2D48]"
                        >
                          {item.title}{" "}
                          <span className="text-[#71717A]">· {item.creator.name}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Remover ${item.title} da playlist`}
                          onClick={() => removeTrackFromPlaylist(pl.id, item.id)}
                          className="rounded-lg p-1 text-[#71717A] hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  {/* Liquid Glass Select for adding catalog track */}
                  {addableItems.length > 0 && (
                    <div className="mt-3 border-t border-white/[0.07] pt-3">
                      <GlassSelect
                        label="Adicionar faixa"
                        placeholder="+ Escolher faixa do catálogo..."
                        value={null}
                        onValueChange={(trackId) => {
                          if (!trackId) return;
                          const picked = lookupItem(trackId);
                          addTrackToPlaylist(pl.id, trackId);
                          if (picked) {
                            toast.success(`"${picked.title}" adicionada em ${pl.title}`);
                          }
                        }}
                        options={addableItems.map((m) => ({
                          value: m.id,
                          label: `${m.title} — ${m.creator.name}`,
                        }))}
                        className="w-full"
                      />
                    </div>
                  )}
                </GlassPanel>
              );
            })}
          </div>
        </div>
      )}

      {tab === "favorites" && (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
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
            <GlassPanel variant="surface" className="p-8 text-center text-sm text-[#A1A1AA]">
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
                        <span className="mr-2 font-mono text-[#FA2D48]">
                          {formatDuration(bm.timestampSeconds)}
                        </span>
                        {bm.note}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="Excluir marcador"
                    onClick={() => {
                      removeBookmark(bm.id);
                      toast("Marcador removido");
                    }}
                    className="rounded-lg p-2 text-[#71717A] hover:bg-rose-500/15 hover:text-rose-300"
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
