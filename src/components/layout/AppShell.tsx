"use client";

import type { ReactNode } from "react";
import { AdaptiveBackdrop } from "@/components/design-system";
import { ContextDrawer } from "@/components/layout/ContextDrawer";
import { MobileNav } from "@/components/layout/MobileNav";
import { Sidebar } from "@/components/layout/Sidebar";
import { GlobalPlayer } from "@/components/player/GlobalPlayer";
import { LyricsPanel } from "@/components/player/LyricsPanel";
import { SleepTimerModal } from "@/components/player/SleepTimerModal";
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
    <div className="relative min-h-screen">
      <AdaptiveBackdrop
        primaryColor={track.dominantColor}
        secondaryColor={track.secondaryColor}
        intensity="medium"
      />

      <div className="mx-auto flex max-w-[1640px] gap-4 p-3 pb-[152px] lg:p-4 lg:pb-[108px]">
        <Sidebar />

        <main className="glass-subtle min-h-[calc(100vh-170px)] min-w-0 flex-1 overflow-y-auto rounded-2xl px-5 py-6 md:px-8 md:py-8 lg:h-[calc(100vh-110px)] lg:min-h-0">
          {children}
        </main>

        <ContextDrawer />
      </div>

      <GlobalPlayer />
      <MobileNav />
      <VideoSwitchPlayer />
      <LyricsPanel variant="fullscreen" />
      <SleepTimerModal />
    </div>
  );
}
