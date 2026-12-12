"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Moon, X } from "lucide-react";
import { GlassPanel } from "@/components/design-system";
import { usePlayerStore } from "@/store/usePlayerStore";

const PRESETS = [5, 15, 30, 45, 60];

export function SleepTimerModal() {
  const isOpen = usePlayerStore((s) => s.isSleepTimerOpen);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepAtTrackEnd = usePlayerStore((s) => s.sleepAtTrackEnd);
  const setOpen = usePlayerStore((s) => s.setSleepTimerOpen);
  const setSleepTimerMinutes = usePlayerStore((s) => s.setSleepTimerMinutes);
  const setSleepAtTrackEnd = usePlayerStore((s) => s.setSleepAtTrackEnd);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.94, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm"
          >
            <GlassPanel variant="elevated" className="p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
                    <Moon className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Sleep Timer
                    </h2>
                    <p className="text-xs text-[#9CA4B8]">
                      Pausa automática para audiolivros e podcasts
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Fechar temporizador"
                  onClick={() => setOpen(false)}
                  className="rounded-full p-1.5 text-[#9CA4B8] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2">
                {PRESETS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => {
                      setSleepTimerMinutes(minutes);
                      setOpen(false);
                    }}
                    className="rounded-xl border border-white/10 bg-white/[0.04] py-2.5 font-mono text-sm text-white transition hover:border-amber-300/40 hover:bg-amber-400/12"
                  >
                    {minutes} min
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setSleepAtTrackEnd(true);
                    setOpen(false);
                  }}
                  className={[
                    "rounded-xl border py-2.5 text-xs font-medium transition",
                    sleepAtTrackEnd
                      ? "border-amber-300/50 bg-amber-400/20 text-amber-200"
                      : "border-white/10 bg-white/[0.04] text-white hover:border-amber-300/40",
                  ].join(" ")}
                >
                  Fim do cap.
                </button>
              </div>

              {(sleepTimerEndsAt !== null || sleepAtTrackEnd) && (
                <button
                  type="button"
                  onClick={() => {
                    setSleepTimerMinutes(null);
                    setSleepAtTrackEnd(false);
                    setOpen(false);
                  }}
                  className="mt-4 w-full rounded-xl border border-rose-400/25 bg-rose-500/12 py-2.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
                >
                  Desativar temporizador ativo
                </button>
              )}
            </GlassPanel>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
