"use client";

import type { HTMLAttributes, ReactNode } from "react";

export type GlassVariant = "subtle" | "surface" | "elevated";

export interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: GlassVariant;
  interactive?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<GlassVariant, string> = {
  subtle: "glass-subtle",
  surface: "glass-surface",
  elevated: "glass-elevated",
};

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
        "rounded-2xl transition-colors duration-200",
        VARIANT_CLASSES[variant],
        interactive
          ? "hover:border-white/20 hover:bg-white/[0.06] cursor-pointer"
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
