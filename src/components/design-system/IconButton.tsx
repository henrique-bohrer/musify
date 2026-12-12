"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { motion } from "framer-motion";

export interface IconButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
  > {
  label: string;
  active?: boolean;
  variant?: "ghost" | "solid" | "accent";
  size?: "sm" | "md" | "lg";
  children: ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<IconButtonProps["size"]>, string> = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-12 w-12 text-base",
};

export function IconButton({
  label,
  active = false,
  variant = "ghost",
  size = "md",
  className = "",
  disabled,
  children,
  ...rest
}: IconButtonProps) {
  const variantClass =
    variant === "accent"
      ? "bg-white text-[#0B0D12] hover:bg-white/90 shadow-lg shadow-black/30"
      : variant === "solid"
        ? "bg-white/10 text-white hover:bg-white/15 border border-white/10"
        : active
          ? "bg-white/12 text-[var(--ambient-primary)] border border-white/15"
          : "text-[#9CA4B8] hover:text-white hover:bg-white/8";

  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      whileHover={disabled ? undefined : { scale: 1.05 }}
      whileTap={disabled ? undefined : { scale: 0.94 }}
      transition={{ type: "spring", stiffness: 420, damping: 28 }}
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150",
        "disabled:cursor-not-allowed disabled:opacity-35",
        SIZE_CLASSES[size],
        variantClass,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
