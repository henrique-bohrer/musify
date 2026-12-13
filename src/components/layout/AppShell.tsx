"use client";

import type { ReactNode } from "react";
import { AdaptiveBackdrop } from "@/components/design-system";
import { ContextDrawer } from "@/components/layout/ContextDrawer";
import { MobileNav } from "@/components/layout/MobileNav";
import { Sidebar } from "@/components/layout/Sidebar";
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

  return (
    <div className="relative flex h-screen w-full overflow-hidden">
      <AdaptiveBackdrop
        primaryColor={track.dominantColor}
        secondaryColor={track.secondaryColor}
        intensity="subtle"
      />

      {/* Edge-to-edge anchored Sidebar */}
      <Sidebar />

      {/* Main editorial scrolling viewport */}
      <main className="min-w-0 flex-1 overflow-y-auto px-5 py-6 pb-[156px] md:px-9 md:py-8 lg:px-11 lg:pb-[104px]">
        <div className="mx-auto w-full max-w-[1360px]">{children}</div>
      </main>

      {/* Edge-to-edge right contextual rail */}
      <ContextDrawer />

      {/* Docked full-width player & mobile nav */}
      <GlobalPlayer />
      <MobileNav />
      <SpotifyEmbedFallback />
      <VideoSwitchPlayer />
      <NowPlayingFullscreen />
      <SleepTimerModal />
    </div>
  );
}
