"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Compass, Library, Mic, Music2, Radio, Search, Upload } from "lucide-react";

const MOBILE_ITEMS = [
  { href: "/", label: "Início", icon: Compass },
  { href: "/music", label: "Músicas", icon: Music2 },
  { href: "/podcasts", label: "Podcasts", icon: Mic },
  { href: "/audiobooks", label: "Livros", icon: BookOpen },
  { href: "/search", label: "Buscar", icon: Search },
  { href: "/spotify", label: "Spotify", icon: Radio },
  { href: "/import", label: "Importar", icon: Upload },
  { href: "/library", label: "Biblio", icon: Library },
];

export function MobileNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navegação mobile"
      className="glass-elevated fixed inset-x-0 bottom-0 z-40 flex h-[62px] items-center justify-around border-t border-white/10 px-1 lg:hidden"
    >
      {MOBILE_ITEMS.map(({ href, label, icon: Icon }) => {
        const active =
          href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={[
              "flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium transition-colors",
              active ? "text-[var(--ambient-primary)]" : "text-[#9CA4B8]",
            ].join(" ")}
          >
            <Icon className="h-4.5 w-4.5" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
