"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Library, Music2, Radio, Search } from "lucide-react";
import { GlassLens } from "@/components/liquid-glass";

const MOBILE_ITEMS = [
  { href: "/", label: "Início", icon: Compass },
  { href: "/music", label: "Músicas", icon: Music2 },
  { href: "/search", label: "Buscar", icon: Search },
  { href: "/spotify", label: "Spotify", icon: Radio },
  { href: "/library", label: "Biblioteca", icon: Library },
];

export function MobileNav() {
  const pathname = usePathname();

  const activeHref =
    MOBILE_ITEMS.find(({ href }) =>
      href === "/" ? pathname === "/" : pathname.startsWith(href)
    )?.href ?? "/";

  return (
    <nav
      aria-label="Navegação mobile"
      className="fixed inset-x-3 bottom-3 z-40 lg:hidden"
    >
      <div
        role="tablist"
        aria-label="Abas principais"
        data-glass-host=""
        className="float-dock relative isolate grid grid-cols-5 items-center rounded-full p-1"
      >
        <GlassLens value={activeHref} orientation="horizontal" />
        {MOBILE_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = href === activeHref;
          return (
            <Link
              key={href}
              href={href}
              role="tab"
              aria-selected={active}
              className={[
                "relative flex flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10px] font-semibold select-none outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF]",
                active
                  ? "text-white [[data-glass-traveling]_&]:text-[#A1A1AA]"
                  : "text-[#A1A1AA] hover:text-white",
              ].join(" ")}
            >
              {active && (
                <span
                  aria-hidden
                  data-glass-highlight=""
                  className="absolute inset-0 rounded-full bg-[#2a2a33] [[data-glass-moving]_&]:opacity-0"
                />
              )}
              <Icon
                className={[
                  "relative z-20 h-[18px] w-[18px]",
                  active ? "text-[#FA2D48] [[data-glass-traveling]_&]:text-[#A1A1AA]" : "",
                ].join(" ")}
              />
              <span className="relative z-20">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
