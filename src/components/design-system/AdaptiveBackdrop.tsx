"use client";

import { useEffect } from "react";
import { safeHexColor } from "@/lib/security/sanitize";

export interface AdaptiveBackdropProps {
  primaryColor?: string;
  secondaryColor?: string;
  intensity?: "subtle" | "medium" | "immersive";
}

const INTENSITY_OPACITY: Record<NonNullable<AdaptiveBackdropProps["intensity"]>, number> = {
  subtle: 0.16,
  medium: 0.24,
  immersive: 0.36,
};

/**
 * Projects dynamic Adaptive Ambient Glow behind the workspace using
 * strictly validated hex colors (immune to CSS custom property injection).
 */
export function AdaptiveBackdrop({
  primaryColor = "#E8A85A",
  secondaryColor = "#5C7CFA",
  intensity = "medium",
}: AdaptiveBackdropProps) {
  const safePrimary = safeHexColor(primaryColor, "#E8A85A");
  const safeSecondary = safeHexColor(secondaryColor, "#5C7CFA");
  const opacity = INTENSITY_OPACITY[intensity];

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ambient-primary", safePrimary);
    root.style.setProperty("--ambient-secondary", safeSecondary);
  }, [safePrimary, safeSecondary]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#0B0D12]"
    >
      {/* Primary top-left dynamic aura */}
      <div
        className="ambient-orb-layer absolute -left-32 -top-40 h-[560px] w-[560px] rounded-full blur-[120px]"
        style={{
          background: `radial-gradient(circle, ${safePrimary} 0%, transparent 70%)`,
          opacity,
        }}
      />

      {/* Secondary bottom-right dynamic aura */}
      <div
        className="ambient-orb-layer absolute -bottom-48 -right-24 h-[600px] w-[600px] rounded-full blur-[140px]"
        style={{
          background: `radial-gradient(circle, ${safeSecondary} 0%, transparent 72%)`,
          opacity: opacity * 0.85,
        }}
      />

      {/* Subtle vignette to preserve WCAG AA text readability */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at 50% 0%, rgba(11,13,18,0.15) 0%, rgba(11,13,18,0.88) 85%)",
        }}
      />
    </div>
  );
}
