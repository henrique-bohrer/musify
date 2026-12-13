"use client";

import { useMemo, useState } from "react";
import { Bookmark, BookmarkPlus, Moon, Pause, Play, Trash2 } from "lucide-react";
import { FormatBadge, GlassPanel } from "@/components/design-system";
import { COLLECTIONS, getMediaByType } from "@/data/catalog";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

export default function AudiobooksPage() {
  const books = useMemo(
    () => COLLECTIONS.filter((c) => c.type === "audiobook"),
    []
  );
  const chapters = useMemo(() => getMediaByType("audiobook_chapter"), []);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const progressByMediaId = usePlayerStore((s) => s.progressByMediaId);
  const bookmarks = usePlayerStore((s) => s.bookmarks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const addBookmark = usePlayerStore((s) => s.addBookmark);
  const removeBookmark = usePlayerStore((s) => s.removeBookmark);
  const setSleepTimerOpen = usePlayerStore((s) => s.setSleepTimerOpen);

  const [noteByChapter, setNoteByChapter] = useState<Record<string, string>>({});

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <FormatBadge type="audiobook_chapter" />
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Audiolivros
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Continue de onde parou, salve marcadores e ative o temporizador de sono.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSleepTimerOpen(true)}
          className="inline-flex items-center gap-2 self-start rounded-full border border-amber-300/30 bg-amber-400/12 px-4 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-400/20"
        >
          <Moon className="h-4 w-4" />
          Configurar Sleep Timer
        </button>
      </header>

      <div className="space-y-6">
        {books.map((book) => {
          const bookChapters = chapters.filter((c) => c.collectionId === book.id);
          const bookChapterIds = bookChapters.map((c) => c.id);

          return (
            <GlassPanel key={book.id} variant="surface" className="p-6">
              <div className="flex flex-col gap-5 md:flex-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(book.coverUrl)}
                  alt={book.title}
                  className="h-36 w-36 shrink-0 rounded-2xl object-cover shadow-xl ring-1 ring-white/15"
                />
                <div className="min-w-0 flex-1 space-y-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-[#9CA4B8]">
                      {book.genre} · {bookChapters.length} capítulos
                    </p>
                    <h2 className="mt-1 font-display text-2xl font-bold text-white">
                      {book.title}
                    </h2>
                    <p className="mt-1 text-sm text-[#9CA4B8]">{book.description}</p>
                  </div>

                  {/* Chapters list */}
                  <div className="space-y-3">
                    {bookChapters.map((chapter) => {
                      const active = currentTrackId === chapter.id;
                      const saved = progressByMediaId[chapter.id];
                      const displayPos = active
                        ? currentTime
                        : (saved?.positionSeconds ?? 0);
                      const pct = Math.min(
                        100,
                        Math.round((displayPos / chapter.durationSeconds) * 100)
                      );
                      const chapterBookmarks = bookmarks.filter(
                        (b) => b.mediaItemId === chapter.id
                      );

                      return (
                        <div
                          key={chapter.id}
                          className="rounded-xl border border-white/10 bg-white/[0.03] p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <h3 className="font-display text-sm font-semibold text-white">
                                {chapter.title}
                              </h3>
                              <p className="mt-0.5 text-xs text-[#9CA4B8]">
                                {chapter.description}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                active
                                  ? togglePlay()
                                  : playTrack(chapter.id, {
                                      queueIds: bookChapterIds,
                                    })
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
                                  {displayPos > 0
                                    ? `Retomar de ${formatDuration(displayPos)}`
                                    : "Iniciar capítulo"}
                                </>
                              )}
                            </button>
                          </div>

                          {/* Auto-saved progress bar */}
                          <div className="mt-3 flex items-center gap-3">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: book.dominantColor,
                                }}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-[#9CA4B8]">
                              {formatDuration(displayPos)} /{" "}
                              {formatDuration(chapter.durationSeconds)} ({pct}%)
                            </span>
                          </div>

                          {/* Bookmarks section */}
                          <div className="mt-3 space-y-2 border-t border-white/8 pt-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                maxLength={500}
                                value={noteByChapter[chapter.id] ?? ""}
                                onChange={(e) =>
                                  setNoteByChapter((prev) => ({
                                    ...prev,
                                    [chapter.id]: e.target.value,
                                  }))
                                }
                                placeholder="Adicionar nota ao marcador..."
                                className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder:text-[#697288] focus:border-white/25 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const ts = active
                                    ? currentTime
                                    : (saved?.positionSeconds ?? 0);
                                  addBookmark(
                                    chapter.id,
                                    ts,
                                    noteByChapter[chapter.id] ||
                                      `Marcador em ${formatDuration(ts)}`
                                  );
                                  setNoteByChapter((prev) => ({
                                    ...prev,
                                    [chapter.id]: "",
                                  }));
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/8 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15"
                              >
                                <BookmarkPlus className="h-3.5 w-3.5" />
                                Marcar ({formatDuration(displayPos)})
                              </button>
                            </div>

                            {chapterBookmarks.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {chapterBookmarks.map((bm) => (
                                  <div
                                    key={bm.id}
                                    className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs"
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        playTrack(chapter.id, {
                                          queueIds: bookChapterIds,
                                          startAtSeconds: bm.timestampSeconds,
                                        })
                                      }
                                      className="inline-flex items-center gap-1.5 text-left text-[#F4F6FB] hover:text-[var(--ambient-primary)]"
                                    >
                                      <Bookmark className="h-3 w-3 shrink-0 text-[var(--ambient-primary)]" />
                                      <span className="font-mono text-[11px] tabular-nums">
                                        {formatDuration(bm.timestampSeconds)}
                                      </span>
                                      <span className="max-w-[240px] truncate">
                                        — {bm.note}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Excluir marcador"
                                      onClick={() => removeBookmark(bm.id)}
                                      className="text-[#697288] hover:text-rose-300"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </GlassPanel>
          );
        })}
      </div>
    </div>
  );
}
