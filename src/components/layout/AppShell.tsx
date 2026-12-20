"use client";

import { useEffect, type ReactNode } from "react";
import { AdaptiveBackdrop } from "@/components/design-system";
import { ContextDrawer } from "@/components/layout/ContextDrawer";
import { MobileNav } from "@/components/layout/MobileNav";
import { Sidebar } from "@/components/layout/Sidebar";
import { setGlassTempo } from "@/components/liquid-glass";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import { GlobalPlayer } from "@/components/player/GlobalPlayer";
import { NowPlayingFullscreen } from "@/components/player/NowPlayingFullscreen";
import { SleepTimerModal } from "@/components/player/SleepTimerModal";
import { SpotifyEmbedFallback } from "@/components/player/SpotifyEmbedFallback";
import { VideoSwitchPlayer } from "@/components/player/VideoSwitchPlayer";
import { ENRICHED_CATALOG, getMediaById } from "@/data/catalog";
import { usePlayerStore } from "@/store/usePlayerStore";

export function AppShell({ children }: { children: ReactNode }) {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customItems = usePlayerStore((s) => s.customItems);
  const track =
    customItems.find((m) => m.id === currentTrackId) ??
    getMediaById(currentTrackId) ??
    ENRICHED_CATALOG[0]!;

  useEffect(() => {
    setGlassTempo("quick");
  }, []);

  return (
    <div className="relative flex h-dvh w-full overflow-hidden">
      <AdaptiveBackdrop
        primaryColor={track.dominantColor}
        secondaryColor={track.secondaryColor}
        intensity="subtle"
      />

      {/* Quiet editorial sidebar */}
      <Sidebar />

      {/* Main editorial scrolling viewport */}
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-6 pb-[176px] md:px-9 md:py-8 lg:px-11 lg:pb-[116px]">
        <div className="mx-auto w-full max-w-[1360px]">{children}</div>
      </main>

      {/* Right contextual rail */}
      <ContextDrawer />

      {/* Floating glass dock player & iOS-style floating mobile nav */}
      <GlobalPlayer />
      <MobileNav />
      <SpotifyEmbedFallback />
      <VideoSwitchPlayer />
      <NowPlayingFullscreen />
      <SleepTimerModal />

      {/* Global Liquid Glass notifications */}
      <GlassToaster
        side="top"
        align="end"
        gather={false}
        aria-label="Notificações"
        labels={{ less: "Recolher", clear: "Limpar" }}
      />
    </div>
  );
}
