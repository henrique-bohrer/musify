"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Compass,
  Library,
  Mic,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Upload,
} from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { resolveSafeMediaUrl } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

const EXPLORE_ITEMS = [
  { href: "/", label: "Início", icon: Compass },
  { href: "/music", label: "Músicas", icon: Music2 },
  { href: "/podcasts", label: "Podcasts", icon: Mic },
  { href: "/audiobooks", label: "Audiolivros", icon: BookOpen },
];

const LIBRARY_ITEMS = [
  { href: "/library", label: "Biblioteca", icon: Library },
  { href: "/import", label: "Importar", icon: Upload },
  { href: "/spotify", label: "Spotify", icon: Radio },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = usePlayerStore((s) => s.isSidebarCollapsed);
  const toggleCollapsed = usePlayerStore((s) => s.toggleSidebarCollapsed);
  const playlists = usePlayerStore((s) => s.playlists);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const [quickQuery, setQuickQuery] = useState("");

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  return (
    <aside
      aria-label="Navegação principal"
      className={[
        "hidden h-full shrink-0 flex-col border-r border-white/[0.07] bg-[#131316]/95 pb-[108px] transition-[width] duration-200 lg:flex",
        collapsed ? "w-[72px]" : "w-[252px]",
      ].join(" ")}
    >
      {/* Top wordmark + collapse button */}
      <div className="flex h-14 items-center justify-between gap-2 px-4">
        <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FA2D48] font-display text-sm font-black text-white shadow-[0_6px_16px_-6px_rgba(250,45,72,0.75)]">
            M
          </span>
          {!collapsed && (
            <span className="font-display text-[17px] font-bold tracking-tight text-[#F5F5F7]">
              Musify
            </span>
          )}
        </Link>

        <GlassButton
          size="sm"
          material="tinted"
          aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
          onClick={toggleCollapsed}
          className="w-8 !px-0 bg-[#1e1e23] text-[#A1A1AA] hover:text-white"
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </GlassButton>
      </div>

      {/* Liquid Glass quick search input */}
      {!collapsed ? (
        <form onSubmit={handleQuickSearch} className="px-3 pb-3">
          <GlassInput
            size="sm"
            type="search"
            value={quickQuery}
            maxLength={100}
            onValueChange={(next) => setQuickQuery(next)}
            placeholder="Buscar..."
            aria-label="Busca rápida"
            clearLabel="Limpar busca"
            start={<Search />}
            material="tinted"
            className="w-full bg-[#1b1b20] text-[#F5F5F7]"
          />
        </form>
      ) : (
        <div className="flex justify-center px-3 pb-3">
          <GlassButton
            asChild
            size="sm"
            material="tinted"
            aria-label="Buscar"
            className={[
              "w-8 !px-0",
              pathname.startsWith("/search")
                ? "bg-[#FA2D48] text-white"
                : "bg-[#1e1e23] text-[#A1A1AA]",
            ].join(" ")}
          >
            <Link href="/search" title="Buscar">
              <Search />
            </Link>
          </GlassButton>
        </div>
      )}

      {/* Scrollable navigation groups */}
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-1">
        {/* Explore group */}
        <nav className="space-y-0.5">
          {!collapsed && (
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-[#71717A]">
              Explorar
            </p>
          )}
          {EXPLORE_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                title={collapsed ? label : undefined}
                className={[
                  "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors",
                  collapsed ? "justify-center" : "",
                  active
                    ? "bg-white/[0.09] text-white"
                    : "text-[#D4D4D8] hover:bg-white/[0.05] hover:text-white",
                ].join(" ")}
              >
                <Icon
                  className={[
                    "h-4 w-4 shrink-0",
                    active ? "text-[#FA2D48]" : "text-[#A1A1AA]",
                  ].join(" ")}
                />
                {!collapsed && <span className="truncate">{label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Library group */}
        <nav className="space-y-0.5">
          {!collapsed && (
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-[#71717A]">
              Sua Biblioteca
            </p>
          )}
          {LIBRARY_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                title={collapsed ? label : undefined}
                className={[
                  "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors",
                  collapsed ? "justify-center" : "",
                  active
                    ? "bg-white/[0.09] text-white"
                    : "text-[#D4D4D8] hover:bg-white/[0.05] hover:text-white",
                ].join(" ")}
              >
                <Icon
                  className={[
                    "h-4 w-4 shrink-0",
                    active ? "text-[#FA2D48]" : "text-[#A1A1AA]",
                  ].join(" ")}
                />
                {!collapsed && <span className="truncate">{label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Playlists with real mini-covers */}
        {!collapsed && playlists.length > 0 && (
          <div className="space-y-1 border-t border-white/[0.07] pt-4">
            <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-[#71717A]">
              Playlists
            </p>
            {playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  const firstId = pl.itemIds[0];
                  if (firstId) playTrack(firstId, { queueIds: pl.itemIds });
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-white/[0.05]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(pl.coverUrl)}
                  alt=""
                  className="h-7 w-7 shrink-0 rounded-md object-cover ring-1 ring-white/10"
                />
                <span className="truncate text-[13px] text-[#D4D4D8]">
                  {pl.title}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
