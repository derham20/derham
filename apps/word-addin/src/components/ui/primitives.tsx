import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ChipColor } from "@/lib/severity";

const CHIP_COLORS: Record<ChipColor, string> = {
  orange: "bg-orange-500/10 text-orange-700",
  lime: "bg-green-500/10 text-green-700",
  rose: "bg-red-500/10 text-red-700",
  yellow: "bg-amber-500/10 text-amber-700",
  blue: "bg-blue-500/10 text-blue-700",
  gray: "bg-muted text-foreground",
};

export function Chip({
  color = "gray",
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { color?: ChipColor }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        CHIP_COLORS[color],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

type ButtonVariant = "primary" | "outline" | "ghost" | "subtle" | "danger";
type ButtonSize = "xs" | "sm" | "md" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabledReason?: string;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-gradient-to-b from-orange-500 to-orange-600 text-white shadow-xs hover:from-orange-400 hover:to-orange-500 active:from-orange-600 active:to-orange-700 disabled:from-neutral-200 disabled:to-neutral-300 disabled:text-neutral-500",
  outline:
    "border border-neutral-200 bg-white text-foreground shadow-2xs hover:bg-neutral-100 active:bg-neutral-200 disabled:text-neutral-400 disabled:bg-neutral-50",
  ghost:
    "bg-orange-50 text-orange-700 hover:bg-orange-100 active:bg-orange-200 disabled:bg-neutral-100 disabled:text-neutral-400",
  subtle:
    "bg-transparent text-muted-foreground hover:bg-neutral-100 hover:text-foreground disabled:text-neutral-300",
  danger:
    "bg-gradient-to-b from-red-500 to-red-600 text-white hover:from-red-400 hover:to-red-500 disabled:opacity-50",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  xs: "h-7 px-2.5 text-xs gap-1 rounded-full",
  sm: "h-8 px-3 text-xs gap-1.5 rounded-full",
  md: "h-9 px-4 text-sm gap-2 rounded-full",
  icon: "size-8 p-0 rounded-full",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  disabled,
  disabledReason,
  title,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  const button = (
    <button
      type={type}
      disabled={disabled}
      title={!disabled ? title : undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-medium transition-all select-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40",
        "disabled:pointer-events-none disabled:cursor-not-allowed",
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );

  // Disabled buttons suppress native hover tooltips in several webviews; wrap so FR-UI-05 tooltips always show.
  if (disabled && (disabledReason || title)) {
    const fullWidth = className?.includes("w-full");
    return (
      <span
        title={disabledReason || title}
        className={cn("inline-flex cursor-not-allowed", fullWidth && "w-full")}
      >
        {button}
      </span>
    );
  }

  return button;
}

export function IslandCard({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-2xl border border-neutral-200/80 bg-card p-3.5 shadow-island", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn("h-2 w-full overflow-hidden rounded-full bg-neutral-200", className)}
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-500 transition-[width] duration-300 ease-out"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{children}</span>
      {right}
    </div>
  );
}
