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
        "hidden h-full shrink-0 flex-col border-r border-white/[0.08] bg-[#161619] pb-[84px] transition-[width] duration-200 lg:flex",
        collapsed ? "w-[68px]" : "w-[248px]",
      ].join(" ")}
    >
      {/* Top wordmark */}
      <div className="flex h-14 items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#FA2D48] font-display text-sm font-black text-white">
            M
          </span>
          {!collapsed && (
            <span className="font-display text-[17px] font-bold tracking-tight text-[#F5F5F7]">
              Musify
            </span>
          )}
        </Link>

        <button
          type="button"
          aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
          onClick={toggleCollapsed}
          className="rounded-md p-1.5 text-[#71717A] transition hover:bg-white/[0.06] hover:text-white"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Apple Music style integrated quick search */}
      {!collapsed ? (
        <form onSubmit={handleQuickSearch} className="px-3 pb-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={quickQuery}
              maxLength={100}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Buscar"
              aria-label="Busca rápida"
              className="w-full rounded-lg border border-white/[0.08] bg-[#111113] py-1.5 pl-8 pr-2.5 text-xs text-[#F5F5F7] placeholder:text-[#71717A] focus:border-[#FA2D48]/70 focus:outline-none"
            />
          </div>
        </form>
      ) : (
        <div className="px-3 pb-3">
          <Link
            href="/search"
            title="Buscar"
            className={[
              "flex h-9 w-full items-center justify-center rounded-lg transition",
              pathname.startsWith("/search")
                ? "bg-white/[0.1] text-[#FA2D48]"
                : "text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white",
            ].join(" ")}
          >
            <Search className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Scrollable navigation groups */}
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-1">
        {/* Explore group */}
        <nav className="space-y-0.5">
          {!collapsed && (
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold text-[#71717A]">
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
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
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
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold text-[#71717A]">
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
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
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
            <p className="px-2.5 pb-1 text-[11px] font-semibold text-[#71717A]">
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
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-white/[0.05]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveSafeMediaUrl(pl.coverUrl)}
                  alt=""
                  className="h-7 w-7 shrink-0 rounded object-cover ring-1 ring-white/10"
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
