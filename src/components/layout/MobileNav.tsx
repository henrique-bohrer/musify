"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Library, Music2, Radio, Search } from "lucide-react";

const MOBILE_ITEMS = [
  { href: "/", label: "Início", icon: Compass },
  { href: "/music", label: "Músicas", icon: Music2 },
  { href: "/search", label: "Buscar", icon: Search },
  { href: "/spotify", label: "Spotify", icon: Radio },
  { href: "/library", label: "Biblioteca", icon: Library },
];

export function MobileNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navegação mobile"
      className="dock-bar fixed inset-x-0 bottom-0 z-40 flex h-[60px] items-center justify-around px-2 lg:hidden"
    >
      {MOBILE_ITEMS.map(({ href, label, icon: Icon }) => {
        const active =
          href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={[
              "flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-medium transition-colors",
              active ? "text-[#FA2D48]" : "text-[#A1A1AA]",
            ].join(" ")}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
