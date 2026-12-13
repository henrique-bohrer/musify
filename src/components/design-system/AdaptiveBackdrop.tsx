"use client";

import { useEffect } from "react";
import { safeHexColor } from "@/lib/security/sanitize";

export interface AdaptiveBackdropProps {
  primaryColor?: string;
  secondaryColor?: string;
  intensity?: "subtle" | "medium" | "immersive";
}

/**
 * Subtle editorial top wash inspired by Apple Music:
 * - No floating AI neon blobs; lets album artwork carry the color of the interface.
 * - Strictly validates hex colors against CSS custom property injection.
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

  const alphaHex =
    intensity === "immersive" ? "30" : intensity === "medium" ? "18" : "12";

  return (
    <div
      aria-hidden="true"
      className="ambient-wash pointer-events-none fixed inset-0 -z-10 bg-[#111113]"
      style={{
        backgroundImage: `linear-gradient(180deg, ${safePrimary}${alphaHex} 0%, rgba(17,17,19,0) 420px)`,
      }}
    />
  );
}
