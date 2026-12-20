"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Mic, Music2, Users } from "lucide-react";
import { GlassPanel, MediaCard } from "@/components/design-system";
import { GlassTabs } from "@/components/liquid-glass";
import {
  GlassSearch,
  type GlassSearchLayer,
} from "@/components/liquid-glass/glass-search";
import { CREATORS, ENRICHED_CATALOG } from "@/data/catalog";
import { sanitizeSearchQuery } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { MediaType } from "@/types/media";

type FilterTab = "all" | MediaType;

const FILTER_TABS: { value: FilterTab; label: string }[] = [
  { value: "all", label: "Tudo" },
  { value: "music", label: "Músicas" },
  { value: "podcast_episode", label: "Podcasts" },
  { value: "audiobook_chapter", label: "Audiolivros" },
];

export default function SearchPage() {
  const [rawQuery, setRawQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    return sanitizeSearchQuery(
      new URLSearchParams(window.location.search).get("q") ?? ""
    );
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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(sanitizeSearchQuery(rawQuery));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  const combined = useMemo(
    () => [...customItems, ...ENRICHED_CATALOG],
    [customItems]
  );

  // Multi-layer Liquid Glass search (Músicas, Podcasts, Audiolivros, Artistas)
  const searchLayers = useMemo<GlassSearchLayer[]>(() => {
    const mapItem = (item: (typeof combined)[number]) => ({
      value: item.id,
      label: item.title,
      description: `${item.creator.name} · ${item.collection.title}`,
      keywords: [
        item.creator.name,
        item.collection.title,
        item.genre,
        ...item.chapters.map((c) => c.title),
      ],
    });

    return [
      {
        value: "music",
        label: "Músicas",
        icon: <Music2 />,
        items: combined.filter((m) => m.type === "music").map(mapItem),
      },
      {
        value: "podcast_episode",
        label: "Podcasts",
        icon: <Mic />,
        items: combined
          .filter((m) => m.type === "podcast_episode")
          .map(mapItem),
      },
      {
        value: "audiobook_chapter",
        label: "Audiolivros",
        icon: <BookOpen />,
        items: combined
          .filter((m) => m.type === "audiobook_chapter")
          .map(mapItem),
      },
      {
        value: "artists",
        label: "Artistas",
        icon: <Users />,
        items: CREATORS.map((c) => ({
          value: c.id,
          label: c.name,
          description: c.bio,
          keywords: [c.role],
        })),
      },
    ];
  }, [combined]);

  const results = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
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
  }, [debouncedQuery, activeTab, combined]);

  const queueIds = useMemo(() => results.map((r) => r.id), [results]);

  return (
    <div className="space-y-8">
      <header className="space-y-5 border-b border-white/[0.08] pb-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Busca Unificada
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Pesquise por músicas, podcasts, audiolivros ou artistas — as camadas se separam em gotas de vidro ao focar.
          </p>
        </div>

        {/* Multi-layer Liquid Glass Search */}
        <div className="relative z-20 max-w-xl">
          <GlassSearch
            label="Buscar no catálogo"
            placeholder="Título, artista, gênero ou capítulo..."
            empty="Nenhum resultado encontrado"
            layers={searchLayers}
            layersAfter={900}
            limit={8}
            className="w-full"
            onQueryChange={(q) => setRawQuery(q)}
            onLayerChange={(layer) => {
              if (
                layer === "music" ||
                layer === "podcast_episode" ||
                layer === "audiobook_chapter"
              ) {
                setActiveTab(layer);
              } else {
                setActiveTab("all");
              }
            }}
            onAction={(item, layer) => {
              if (layer.value === "artists") {
                const artistTracks = combined.filter(
                  (m) => m.creatorId === item.value
                );
                const first = artistTracks[0];
                if (first) {
                  playTrack(first.id, {
                    queueIds: artistTracks.map((t) => t.id),
                  });
                  openNowPlaying();
                }
                return;
              }
              playTrack(item.value, { queueIds });
              openNowPlaying();
            }}
          />
        </div>

        {/* Category Filter Tabs (Liquid Glass travelling lens) */}
        <div className="no-scrollbar overflow-x-auto pb-0.5">
          <GlassTabs<FilterTab>
            aria-label="Filtrar por formato"
            size="sm"
            value={activeTab}
            onValueChange={setActiveTab}
            highlightClassName="bg-[#2a2a33]"
            options={FILTER_TABS}
          />
        </div>
      </header>

      {debouncedQuery && (
        <p className="text-xs text-[#A1A1AA]" role="status">
          {results.length} resultado(s) para{" "}
          <span className="font-medium text-white">&ldquo;{debouncedQuery}&rdquo;</span>
        </p>
      )}

      {results.length > 0 ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Tente outro termo ou limpe os filtros de formato acima.
          </p>
        </GlassPanel>
      )}
    </div>
  );
}
