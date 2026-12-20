"use client";

import { Moon } from "lucide-react";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { toast } from "@/components/liquid-glass/glass-toast";
import { usePlayerStore } from "@/store/usePlayerStore";

const PRESETS = [5, 15, 30, 45, 60];

export function SleepTimerModal() {
  const isOpen = usePlayerStore((s) => s.isSleepTimerOpen);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepAtTrackEnd = usePlayerStore((s) => s.sleepAtTrackEnd);
  const setOpen = usePlayerStore((s) => s.setSleepTimerOpen);
  const setSleepTimerMinutes = usePlayerStore((s) => s.setSleepTimerMinutes);
  const setSleepAtTrackEnd = usePlayerStore((s) => s.setSleepAtTrackEnd);

  const hasActiveTimer = sleepTimerEndsAt !== null || sleepAtTrackEnd;

  return (
    <GlassDialog open={isOpen} onOpenChange={(next) => setOpen(next)}>
      <GlassDialogContent className="w-[min(24rem,calc(100%-2rem))]">
        <GlassDialogIcon>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
            <Moon className="h-5 w-5" />
          </span>
        </GlassDialogIcon>
        <GlassDialogTitle>Sleep Timer</GlassDialogTitle>
        <GlassDialogDescription>
          Pausa automática da reprodução para músicas, podcasts e audiolivros.
        </GlassDialogDescription>

        <div className="grid grid-cols-3 gap-2 pt-1">
          {PRESETS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => {
                setSleepTimerMinutes(minutes);
                setOpen(false);
                toast.success(`Sleep Timer definido para ${minutes} min`);
              }}
              className="h-11 rounded-2xl bg-white/[0.08] font-mono text-sm font-medium text-white transition hover:bg-white/[0.16] active:scale-[0.97]"
            >
              {minutes} min
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSleepAtTrackEnd(true);
              setOpen(false);
              toast.success("Pausa agendada para o fim da faixa");
            }}
            className={[
              "h-11 rounded-2xl text-xs font-semibold transition active:scale-[0.97]",
              sleepAtTrackEnd
                ? "bg-amber-400/25 text-amber-200 ring-1 ring-amber-300/40"
                : "bg-white/[0.08] text-white hover:bg-white/[0.16]",
            ].join(" ")}
          >
            Fim da faixa
          </button>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>Fechar</GlassDialogClose>
          {hasActiveTimer && (
            <GlassDialogClose
              variant="destructive"
              onClick={() => {
                setSleepTimerMinutes(null);
                setSleepAtTrackEnd(false);
                toast("Sleep Timer desativado");
              }}
            >
              Desativar
            </GlassDialogClose>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
