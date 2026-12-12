"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Compass,
  Disc3,
  Library,
  Mic,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Upload,
} from "lucide-react";
import { usePlayerStore } from "@/store/usePlayerStore";

const NAV_ITEMS = [
  { href: "/", label: "Início", icon: Compass },
  { href: "/music", label: "Músicas", icon: Music2 },
  { href: "/podcasts", label: "Podcasts", icon: Mic },
  { href: "/audiobooks", label: "Audiolivros", icon: BookOpen },
  { href: "/search", label: "Buscar", icon: Search },
  { href: "/library", label: "Biblioteca", icon: Library },
  { href: "/import", label: "Importar Mídia", icon: Upload },
  { href: "/spotify", label: "Spotify", icon: Radio },
];

export function Sidebar() {
  const pathname = usePathname();
  const collapsed = usePlayerStore((s) => s.isSidebarCollapsed);
  const toggleCollapsed = usePlayerStore((s) => s.toggleSidebarCollapsed);
  const playlists = usePlayerStore((s) => s.playlists);
  const playTrack = usePlayerStore((s) => s.playTrack);

  return (
    <aside
      aria-label="Navegação principal"
      className={[
        "glass-subtle hidden h-[calc(100vh-110px)] shrink-0 flex-col justify-between rounded-2xl p-3 transition-[width] duration-300 lg:flex",
        collapsed ? "w-[74px]" : "w-[244px]",
      ].join(" ")}
    >
      <div className="flex flex-col gap-6 overflow-hidden">
        {/* Brand header */}
        <div className="flex items-center justify-between px-1.5 pt-1">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#0B0D12] shadow-lg"
              style={{
                background:
                  "linear-gradient(135deg, var(--ambient-primary), #ffffff)",
              }}
            >
              <Disc3 className="h-5 w-5" />
            </span>
            {!collapsed && (
              <div className="truncate">
                <span className="block font-display text-base font-bold tracking-tight text-white">
                  Musify
                </span>
                <span className="block font-mono text-[10px] uppercase tracking-[0.2em] text-[#9CA4B8]">
                  Acoustic
                </span>
              </div>
            )}
          </Link>

          <button
            type="button"
            aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
            onClick={toggleCollapsed}
            className="rounded-lg p-1.5 text-[#9CA4B8] transition hover:bg-white/10 hover:text-white"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                title={collapsed ? label : undefined}
                className={[
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
                  active
                    ? "bg-white/12 text-white shadow-inner ring-1 ring-white/15"
                    : "text-[#9CA4B8] hover:bg-white/[0.06] hover:text-white",
                ].join(" ")}
              >
                <Icon
                  className={[
                    "h-4.5 w-4.5 shrink-0",
                    active ? "text-[var(--ambient-primary)]" : "",
                  ].join(" ")}
                />
                {!collapsed && <span className="truncate">{label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Quick Playlists */}
        {!collapsed && (
          <div className="flex flex-col gap-2 border-t border-white/8 pt-4">
            <p className="px-3 font-mono text-[10px] uppercase tracking-[0.18em] text-[#697288]">
              Suas Playlists
            </p>
            <div className="flex max-h-48 flex-col gap-1 overflow-y-auto pr-1">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    const firstId = pl.itemIds[0];
                    if (firstId) playTrack(firstId, { queueIds: pl.itemIds });
                  }}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-[#9CA4B8] transition hover:bg-white/[0.06] hover:text-white"
                >
                  <span className="truncate">{pl.title}</span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] text-[#697288]">
                    {pl.itemIds.length}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Shortcuts hint */}
      {!collapsed && (
        <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5 text-[11px] text-[#9CA4B8]">
          <p className="font-medium text-white/90">Atalhos rápidos</p>
          <p className="mt-1 font-mono text-[10px] text-[#697288]">
            Espaço: Play · ←/→: Seek · M: Mudo · L: Letras
          </p>
        </div>
      )}
    </aside>
  );
}
