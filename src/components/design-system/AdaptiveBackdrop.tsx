"use client";

import { useEffect } from "react";
import { safeHexColor } from "@/lib/security/sanitize";

export interface AdaptiveBackdropProps {
  primaryColor?: string;
  secondaryColor?: string;
  intensity?: "subtle" | "medium" | "immersive";
}

/**
 * Ambient light taken from the current artwork.
 * Two soft radial pools (top-left from the dominant colour, bottom-right from the secondary)
 * over the charcoal canvas. They are plain CSS gradients on purpose: the Liquid Glass
 * controls repaint linear/radial gradients behind them, so the glass picks up the cover's
 * colour as it bends. Hex values are validated against CSS custom-property injection.
 */
export function AdaptiveBackdrop({
  primaryColor = "#FA2D48",
  secondaryColor = "#FF5500",
  intensity = "subtle",
}: AdaptiveBackdropProps) {
  const safePrimary = safeHexColor(primaryColor, "#FA2D48");
  const safeSecondary = safeHexColor(secondaryColor, "#FF5500");

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ambient-primary", safePrimary);
    root.style.setProperty("--ambient-secondary", safeSecondary);
  }, [safePrimary, safeSecondary]);

  const [a1, a2] =
    intensity === "immersive" ? ["55", "40"] : intensity === "medium" ? ["38", "26"] : ["2E", "1C"];

  return (
    <div
      aria-hidden="true"
      className="ambient-wash pointer-events-none fixed inset-0 -z-10 bg-[#0e0e10]"
      style={{
        backgroundImage: [
          `radial-gradient(ellipse 70% 55% at 12% -8%, ${safePrimary}${a1} 0%, rgba(14,14,16,0) 70%)`,
          `radial-gradient(ellipse 55% 45% at 100% 105%, ${safeSecondary}${a2} 0%, rgba(14,14,16,0) 70%)`,
        ].join(", "),
      }}
    />
  );
}
