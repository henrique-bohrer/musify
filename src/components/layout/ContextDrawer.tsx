"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bookmark, BookmarkPlus, ListMusic, Mic2, Trash2, X } from "lucide-react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { LyricsPanel } from "@/components/player/LyricsPanel";
import { QueuePanel } from "@/components/player/QueuePanel";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { formatDuration } from "@/lib/security/sanitize";
import { usePlayerStore, type ContextPanelTab } from "@/store/usePlayerStore";

const DRAWER_TABS = [
  { value: "queue" as const, label: "Fila", icon: <ListMusic /> },
  { value: "lyrics" as const, label: "Letras", icon: <Mic2 /> },
  { value: "chapters" as const, label: "Cap.", icon: <Bookmark /> },
];

export function ContextDrawer() {
  const contextPanel = usePlayerStore((s) => s.contextPanel);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const bookmarks = usePlayerStore((s) => s.bookmarks);
  const addBookmark = usePlayerStore((s) => s.addBookmark);
  const removeBookmark = usePlayerStore((s) => s.removeBookmark);

  const [bookmarkNote, setBookmarkNote] = useState("");
  const track =
    customItems.find((m) => m.id === currentTrackId) ??
    getMediaById(currentTrackId) ??
    ENRICHED_CATALOG[0]!;
  const trackBookmarks = bookmarks.filter((b) => b.mediaItemId === track.id);

  const handleAddBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    addBookmark(
      track.id,
      currentTime,
      bookmarkNote || `Marcador em ${formatDuration(currentTime)}`
    );
    setBookmarkNote("");
    toast.success(`Marcador salvo em ${formatDuration(currentTime)}`);
  };

  return (
    <AnimatePresence>
      {contextPanel !== null && (
        <motion.aside
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 360, damping: 34 }}
          aria-label="Painel contextual"
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[368px] flex-col border-l border-white/[0.08] bg-[#131316]/96 p-4 pb-[112px] backdrop-blur-xl lg:static lg:h-full lg:w-[348px] lg:shrink-0"
        >
          {/* Tabs header */}
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
            <GlassTabs<Exclude<ContextPanelTab, null>>
              aria-label="Alternar painel contextual"
              size="sm"
              value={contextPanel}
              onValueChange={(next) => setContextPanel(next)}
              highlightClassName="bg-[#2a2a33]"
              options={DRAWER_TABS}
            />
            <GlassButton
              size="sm"
              material="tinted"
              aria-label="Fechar painel contextual"
              onClick={() => setContextPanel(null)}
              className="w-8 !px-0 bg-[#1e1e23] text-[#A1A1AA] hover:text-white"
            >
              <X />
            </GlassButton>
          </div>

          {/* Tab body */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {contextPanel === "queue" && <QueuePanel />}

            {contextPanel === "lyrics" && <LyricsPanel variant="drawer" />}

            {contextPanel === "chapters" && (
              <div className="space-y-5">
                {/* Chapters list */}
                <div className="space-y-2">
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                    Capítulos ({track.chapters.length})
                  </h3>
                  {track.chapters.length > 0 ? (
                    <div className="space-y-1.5">
                      {track.chapters.map((ch) => {
                        const isActive =
                          currentTime >= ch.startSeconds &&
                          (ch.endSeconds === undefined || currentTime < ch.endSeconds);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => requestSeek(ch.startSeconds)}
                            className={[
                              "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition",
                              isActive
                                ? "border-white/20 bg-white/[0.1] text-white"
                                : "border-white/[0.05] bg-white/[0.025] text-[#A1A1AA] hover:border-white/[0.12] hover:text-white",
                            ].join(" ")}
                          >
                            <span className="text-xs font-medium">{ch.title}</span>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ambient-primary)]">
                              {formatDuration(ch.startSeconds)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-[#71717A]">
                      Este item não possui capítulos internos.
                    </p>
                  )}
                </div>

                {/* Bookmarks creation + list */}
                <div className="space-y-3 border-t border-white/[0.08] pt-4">
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                    Marcadores ({trackBookmarks.length})
                  </h3>

                  <form onSubmit={handleAddBookmark} className="space-y-2.5">
                    <GlassInput
                      size="sm"
                      maxLength={500}
                      value={bookmarkNote}
                      onValueChange={setBookmarkNote}
                      clearLabel="Limpar anotação"
                      placeholder={`Anotação em ${formatDuration(currentTime)}...`}
                      material="tinted"
                      className="w-full bg-[#1b1b20] text-white"
                    />
                    <GlassButton
                      type="submit"
                      size="sm"
                      material="tinted"
                      icon={<BookmarkPlus />}
                      iconPosition="start"
                      className="w-full bg-white text-[#111113]"
                    >
                      Salvar em {formatDuration(currentTime)}
                    </GlassButton>
                  </form>

                  <div className="space-y-1.5">
                    {trackBookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => requestSeek(bm.timestampSeconds)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="font-mono text-[11px] tabular-nums text-[var(--ambient-primary)]">
                            {formatDuration(bm.timestampSeconds)}
                          </span>
                          <p className="mt-0.5 break-words text-xs text-[#F4F6FB]">
                            {bm.note}
                          </p>
                        </button>
                        <button
                          type="button"
                          aria-label="Remover marcador"
                          onClick={() => removeBookmark(bm.id)}
                          className="rounded-lg p-1 text-[#71717A] hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
