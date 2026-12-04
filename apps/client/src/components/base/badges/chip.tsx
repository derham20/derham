import type { HTMLAttributes, Ref } from "react";
import { cx, sortCx } from "@/utils/cx";

/**
 * Figma source: Board UI → dashboard 1 "Chip" layers (status chips, delta
 * chips, price chips, role chips — e.g. nodes 3731:3273, 3731:3094, 3731:3280,
 * 3731:3055).
 *
 * Colored label chip. Three emphasis levels, all rounded radius/md (6px),
 * px 6:
 *
 *   bold    py 2, Body 1/Medium   (14/20/500) — status + percentage deltas
 *   subtle  py 4, Body 1/Medium   (14/20/500) — price chips
 *   caption py 4, Caption 1/Medium (12/16/500, tracking .15) — role tags
 *
 * Status pairs are semantic so the same component follows both Figma modes:
 *   lime    light 200/800 · dark 950 @ 60% / 500
 *   rose    light 200/800 · dark 950 @ 60% / 500
 *   yellow  light 200/800 · dark 950 @ 60% / 500
 *   cyan    light 200/800 · dark 950 @ 60% / 400
 *   blue    light 200/800 · dark 950 @ 60% / 300 (same dark status recipe;
 *           first needed by the medical template's "In treatment" status)
 *   purple  light 100/600 · dark 900/300 (AI profile delta chips)
 *   neutral bg color/neutral/200 text color/neutral/500
 *   gray    bg color/neutral/100 text color/neutral/800
 *   soft    bg background/secondary/default text text/secondary
 */

type ChipVariant = "bold" | "subtle" | "caption";
export type ChipColor = "orange" | "lime" | "rose" | "yellow" | "cyan" | "blue" | "purple" | "neutral" | "gray" | "soft";

/** Background and text pair per colour, shared with Tag Group's tags.
 *  Derham recipe (DESIGN.md "Status and semantic colors"): a -500/10 tint with
 *  -700 text, which passes AA on every tint (-600 fails for amber/green/orange). */
export const CHIP_COLORS: Record<ChipColor, string> = {
  orange: "bg-orange-500/10 text-orange-700",
  lime: "bg-green-500/10 text-green-700",
  rose: "bg-red-500/10 text-red-700",
  yellow: "bg-amber-500/10 text-amber-700",
  cyan: "bg-cyan-500/10 text-cyan-700",
  blue: "bg-blue-500/10 text-blue-700",
  purple: "bg-purple-500/10 text-purple-700",
  neutral: "bg-muted text-foreground",
  gray: "bg-muted text-foreground",
  soft: "bg-muted text-muted-foreground",
};

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: ChipVariant;
  color?: ChipColor;
  ref?: Ref<HTMLSpanElement>;
}

const styles = sortCx({
  // DESIGN.md chip: a tinted pill, text-xs font-medium, 4px × 10px.
  base: "inline-flex items-center justify-center rounded-full px-2.5 whitespace-nowrap text-xs font-medium",
  variant: {
    bold: "py-1",
    subtle: "py-1",
    caption: "py-1",
  },
  color: CHIP_COLORS,
});

export function Chip({
  variant = "bold",
  color = "neutral",
  className,
  ref,
  ...props
}: ChipProps) {
  return (
    <span
      ref={ref}
      className={cx(styles.base, styles.variant[variant], styles.color[color], className)}
      {...props}
    />
  );
}
