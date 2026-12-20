"use client";

import type { HTMLAttributes, ReactNode } from "react";

export type GlassVariant = "subtle" | "surface" | "elevated";

export interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: GlassVariant;
  interactive?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<GlassVariant, string> = {
  subtle: "bg-white/[0.025] border border-white/[0.06]",
  surface: "bg-[#151518] border border-white/[0.07]",
  elevated:
    "bg-[#1a1a1f] border border-white/[0.11] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.85)]",
};

/**
 * Quiet editorial container surface.
 * Real WebGL2 Liquid Glass is reserved for interactive controls and floating overlays
 * over artwork/colour so panels remain legible and uncluttered.
 */
export function GlassPanel({
  variant = "surface",
  interactive = false,
  className = "",
  children,
  ...rest
}: GlassPanelProps) {
  return (
    <div
      className={[
        "rounded-2xl transition-colors duration-150",
        VARIANT_CLASSES[variant],
        interactive
          ? "cursor-pointer hover:border-white/[0.14] hover:bg-white/[0.045]"
          : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </div>
  );
}
