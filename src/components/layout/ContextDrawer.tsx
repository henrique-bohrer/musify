"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bookmark, BookmarkPlus, ListMusic, Mic2, Trash2, X } from "lucide-react";
import { LyricsPanel } from "@/components/player/LyricsPanel";
import { QueuePanel } from "@/components/player/QueuePanel";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { formatDuration } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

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
    addBookmark(track.id, currentTime, bookmarkNote || `Marcador em ${formatDuration(currentTime)}`);
    setBookmarkNote("");
  };

  return (
    <AnimatePresence>
      {contextPanel !== null && (
        <motion.aside
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 340, damping: 32 }}
          aria-label="Painel contextual"
          className="glass-surface fixed inset-y-3 right-3 z-40 flex w-[calc(100%-24px)] max-w-[360px] flex-col rounded-2xl p-4 lg:static lg:h-[calc(100vh-110px)] lg:w-[340px] lg:shrink-0"
        >
          {/* Tabs header */}
          <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setContextPanel("queue")}
                className={[
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  contextPanel === "queue"
                    ? "bg-white/14 text-white"
                    : "text-[#9CA4B8] hover:text-white",
                ].join(" ")}
              >
                <ListMusic className="h-3.5 w-3.5" />
                Fila
              </button>
              <button
                type="button"
                onClick={() => setContextPanel("lyrics")}
                className={[
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  contextPanel === "lyrics"
                    ? "bg-white/14 text-white"
                    : "text-[#9CA4B8] hover:text-white",
                ].join(" ")}
              >
                <Mic2 className="h-3.5 w-3.5" />
                Letras
              </button>
              <button
                type="button"
                onClick={() => setContextPanel("chapters")}
                className={[
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  contextPanel === "chapters"
                    ? "bg-white/14 text-white"
                    : "text-[#9CA4B8] hover:text-white",
                ].join(" ")}
              >
                <Bookmark className="h-3.5 w-3.5" />
                Capítulos
              </button>
            </div>
            <button
              type="button"
              aria-label="Fechar painel contextual"
              onClick={() => setContextPanel(null)}
              className="rounded-lg p-1 text-[#9CA4B8] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Tab body */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {contextPanel === "queue" && <QueuePanel />}

            {contextPanel === "lyrics" && <LyricsPanel variant="drawer" />}

            {contextPanel === "chapters" && (
              <div className="space-y-5">
                {/* Chapters list */}
                <div className="space-y-2">
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#9CA4B8]">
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
                                ? "border-white/25 bg-white/12 text-white"
                                : "border-white/5 bg-white/[0.03] text-[#9CA4B8] hover:border-white/15 hover:text-white",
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
                    <p className="text-xs text-[#697288]">
                      Este item não possui capítulos internos.
                    </p>
                  )}
                </div>

                {/* Bookmarks creation + list */}
                <div className="space-y-3 border-t border-white/10 pt-4">
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#9CA4B8]">
                    Marcadores ({trackBookmarks.length})
                  </h3>

                  <form onSubmit={handleAddBookmark} className="space-y-2">
                    <input
                      type="text"
                      maxLength={500}
                      value={bookmarkNote}
                      onChange={(e) => setBookmarkNote(e.target.value)}
                      placeholder={`Anotação em ${formatDuration(currentTime)}...`}
                      className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-xs text-white placeholder:text-[#697288] focus:border-white/30 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/12 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/20"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      Salvar marcador em {formatDuration(currentTime)}
                    </button>
                  </form>

                  <div className="space-y-1.5">
                    {trackBookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] p-2.5"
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
                          className="rounded p-1 text-[#697288] hover:bg-rose-500/20 hover:text-rose-300"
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
