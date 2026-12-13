"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { GlassPanel, MediaCard } from "@/components/design-system";
import { ENRICHED_CATALOG } from "@/data/catalog";
import { sanitizeSearchQuery } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { MediaType } from "@/types/media";

type FilterTab = "all" | MediaType;

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: "all", label: "Tudo" },
  { id: "music", label: "Músicas" },
  { id: "podcast_episode", label: "Podcasts" },
  { id: "audiobook_chapter", label: "Audiolivros" },
];

export default function SearchPage() {
  const [rawQuery, setRawQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    return sanitizeSearchQuery(new URLSearchParams(window.location.search).get("q") ?? "");
  });
  const [debouncedQuery, setDebouncedQuery] = useState(rawQuery);
  const [activeTab, setActiveTab] = useState<FilterTab>("all");

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressByMediaId = usePlayerStore((s) => s.progressByMediaId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const openNowPlaying = usePlayerStore((s) => s.openNowPlaying);

  // 250ms debounce + strict sanitization
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(sanitizeSearchQuery(rawQuery));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  const results = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    const combined = [...customItems, ...ENRICHED_CATALOG];
    return combined.filter((item) => {
      if (activeTab !== "all" && item.type !== activeTab) return false;
      if (!q) return true;

      const haystack = [
        item.title,
        item.creator.name,
        item.collection.title,
        item.genre,
        item.description ?? "",
        ...item.chapters.map((c) => c.title),
        ...(item.lyrics?.lines.map((l) => l.text) ?? []),
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [debouncedQuery, activeTab, customItems]);

  const queueIds = useMemo(() => results.map((r) => r.id), [results]);

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">
            Busca Unificada
          </h1>
          <p className="mt-1 text-sm text-[#9CA4B8]">
            Pesquise instantaneamente por músicas, letras, podcasts, capítulos ou audiolivros.
          </p>
        </div>

        <div className="relative max-w-2xl">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#9CA4B8]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={rawQuery}
            maxLength={100}
            onChange={(e) => setRawQuery(e.target.value)}
            aria-label="Buscar no catálogo"
            placeholder="Digite um título, artista, gênero, capítulo ou verso..."
            className="w-full rounded-2xl border border-white/15 bg-white/[0.06] py-3.5 pl-11 pr-11 text-sm text-white placeholder:text-[#697288] focus:border-[var(--ambient-primary)] focus:outline-none"
          />
          {rawQuery && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => {
                setRawQuery("");
                setDebouncedQuery("");
              }}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#9CA4B8] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={[
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
                activeTab === tab.id
                  ? "border-white/30 bg-white text-[#0B0D12]"
                  : "border-white/12 bg-white/[0.04] text-[#9CA4B8] hover:border-white/25 hover:text-white",
              ].join(" ")}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {debouncedQuery && (
        <p className="text-xs text-[#9CA4B8]" role="status">
          {results.length} resultado(s) para{" "}
          <span className="font-medium text-white">&ldquo;{debouncedQuery}&rdquo;</span>
        </p>
      )}

      {results.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {results.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isActive={currentTrackId === item.id}
              isPlaying={isPlaying}
              progressSeconds={progressByMediaId[item.id]?.positionSeconds}
              onPlay={(m) =>
                currentTrackId === m.id
                  ? togglePlay()
                  : playTrack(m.id, { queueIds })
              }
              onSelect={(m) => {
                if (currentTrackId !== m.id) {
                  playTrack(m.id, { queueIds });
                }
                openNowPlaying();
              }}
            />
          ))}
        </div>
      ) : (
        <GlassPanel variant="surface" className="p-10 text-center">
          <p className="font-display text-base font-semibold text-white">
            Nenhum item encontrado
          </p>
          <p className="mt-1 text-xs text-[#9CA4B8]">
            Tente outro termo ou limpe os filtros de formato acima.
          </p>
        </GlassPanel>
      )}
    </div>
  );
}
