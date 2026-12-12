"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Play, Trash2, X } from "lucide-react";
import { getMediaById } from "@/data/catalog";
import { resolvePlayableClientUrl } from "@/lib/media/localMediaDb";
import { formatDuration } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";

export function QueuePanel() {
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const customItems = usePlayerStore((s) => s.customItems);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const reorderQueue = usePlayerStore((s) => s.reorderQueue);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearUpcomingQueue = usePlayerStore((s) => s.clearUpcomingQueue);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">
            Fila de Reprodução
          </h3>
          <p className="text-xs text-[#9CA4B8]">
            Arraste ou use as setas para reordenar ({queue.length} itens)
          </p>
        </div>
        {queue.length > 1 && (
          <button
            type="button"
            onClick={clearUpcomingQueue}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[#9CA4B8] transition hover:border-white/25 hover:text-white"
          >
            <Trash2 className="h-3 w-3" />
            Limpar
          </button>
        )}
      </div>

      <ul className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-1">
        {queue.map((id, index) => {
          const item =
            customItems.find((m) => m.id === id) ?? getMediaById(id);
          if (!item) return null;
          const isCurrent = index === queueIndex;
          const isDropTarget = overIndex === index && dragIndex !== index;

          return (
            <li
              key={`${id}-${index}`}
              draggable
              onDragStart={() => setDragIndex(index)}
              onDragOver={(e) => {
                e.preventDefault();
                setOverIndex(index);
              }}
              onDragLeave={() => setOverIndex(null)}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== index) {
                  reorderQueue(dragIndex, index);
                }
                setDragIndex(null);
                setOverIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
              className={[
                "group flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors",
                isCurrent
                  ? "border-white/25 bg-white/10"
                  : isDropTarget
                    ? "border-[var(--ambient-primary)] bg-white/10"
                    : "border-transparent bg-white/[0.03] hover:border-white/10 hover:bg-white/[0.06]",
              ].join(" ")}
            >
              <span
                className="cursor-grab text-[#697288] active:cursor-grabbing"
                title="Arrastar para reordenar"
              >
                <GripVertical className="h-4 w-4" />
              </span>

              <button
                type="button"
                onClick={() => playTrack(item.id, { queueIds: queue })}
                className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#161A25]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolvePlayableClientUrl(item.resolvedCoverUrl)}
                  alt={item.title}
                  className="h-full w-full object-cover"
                />
                {!isCurrent && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                    <Play className="h-4 w-4 fill-white text-white" />
                  </span>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <p
                  className={[
                    "truncate text-xs font-medium",
                    isCurrent ? "text-[var(--ambient-primary)]" : "text-white",
                  ].join(" ")}
                >
                  {item.title}
                </p>
                <p className="truncate text-[11px] text-[#9CA4B8]">
                  {item.creator.name} ·{" "}
                  <span className="font-mono tabular-nums">
                    {formatDuration(item.durationSeconds)}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100">
                <button
                  type="button"
                  aria-label="Mover para cima"
                  disabled={index === 0}
                  onClick={() => reorderQueue(index, index - 1)}
                  className="rounded p-1 text-[#9CA4B8] hover:bg-white/10 hover:text-white disabled:opacity-25"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Mover para baixo"
                  disabled={index === queue.length - 1}
                  onClick={() => reorderQueue(index, index + 1)}
                  className="rounded p-1 text-[#9CA4B8] hover:bg-white/10 hover:text-white disabled:opacity-25"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                {!isCurrent && (
                  <button
                    type="button"
                    aria-label="Remover da fila"
                    onClick={() => removeFromQueue(index)}
                    className="rounded p-1 text-[#9CA4B8] hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
