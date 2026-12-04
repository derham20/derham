import { Link } from "@tanstack/react-router";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useId, type FormEvent, type ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * The settings page's building blocks: an island with a title bar, label-beside-control rows, switch tiles
 * and the section menu. Light-only Derham styling (DESIGN.md), laid out after the settings mock-up.
 */

/** "Amina Bensalem" -> "AB"; one letter for a single word. */
export function initialsOf(name: string | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

/** A settings island: icon, title and description on top, then its rows, then an optional footer of actions.
 *  With `onSubmit` it is a form, so Enter in a field submits it. */
export function SettingsCard({
  icon: Icon,
  title,
  description,
  action,
  footer,
  onSubmit,
  bodyClassName,
  children,
}: {
  icon: PhosphorIcon;
  title: ReactNode;
  description?: ReactNode;
  /** Beside the title, e.g. the card's main button. */
  action?: ReactNode;
  footer?: ReactNode;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const Root = onSubmit ? "form" : "section";
  return (
    <Root
      aria-labelledby={titleId}
      onSubmit={onSubmit}
      noValidate={onSubmit ? true : undefined}
      className="overflow-hidden rounded-xl border bg-card shadow-island"
    >
      <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-orange-700">
            <Icon className="size-5" />
          </span>
          <div className="flex min-w-0 flex-col">
            <h2 id={titleId} className="text-lg leading-7 font-semibold text-balance">
              {title}
            </h2>
            {description && <p className="text-sm text-muted-foreground text-pretty">{description}</p>}
          </div>
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </header>
      <div className={cn("divide-y border-t px-6", bodyClassName)}>{children}</div>
      {footer && (
        <footer className="flex items-center justify-end gap-3 border-t bg-muted/40 px-6 py-3">{footer}</footer>
      )}
    </Root>
  );
}

/** One setting: its name and what it does on the left, the control on the right (stacked on narrow screens). */
export function SettingRow({
  label,
  htmlFor,
  description,
  children,
}: {
  label: ReactNode;
  /** The control's id, so clicking the name focuses it. */
  htmlFor?: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-8 gap-y-2 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-0.5 md:pt-2">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
            {label}
          </Label>
        ) : (
          <span className="text-sm font-medium text-foreground">{label}</span>
        )}
        {description && <p className="text-sm text-muted-foreground text-pretty">{description}</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>
    </div>
  );
}

/** An on/off option in an inset tile. Disabled ones say why in a tooltip (no dead controls, FR-UI-05). */
export function ToggleTile({
  id,
  icon: Icon,
  title,
  description,
  checked,
  onCheckedChange,
  disabled,
  disabledReason,
  badge,
}: {
  id: string;
  icon: PhosphorIcon;
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  disabledReason?: string;
  badge?: ReactNode;
}) {
  const control = (
    <Switch
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-describedby={`${id}-description`}
    />
  );
  return (
    <div className="flex items-center gap-4 rounded-lg border bg-muted/30 p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-card">
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className={cn("text-sm font-medium", !disabled && "cursor-pointer")}>
            {title}
          </label>
          {badge}
        </div>
        <p id={`${id}-description`} className="text-sm text-muted-foreground text-pretty">
          {description}
        </p>
      </div>
      {disabled && disabledReason ? (
        <Tooltip>
          <TooltipTrigger asChild>
            {/* A disabled switch gets no pointer events, so the span carries the tooltip. */}
            <span tabIndex={0} className="shrink-0 rounded-full focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none">
              {control}
            </span>
          </TooltipTrigger>
          <TooltipContent>{disabledReason}</TooltipContent>
        </Tooltip>
      ) : (
        control
      )}
    </div>
  );
}

export interface SettingsSection {
  id: string;
  label: string;
  icon: PhosphorIcon;
  group: string;
}

/** The section menu: grouped links (each one is a `?tab=`), the current one marked by a gliding pill. */
export function SettingsNav({
  sections,
  active,
  header,
  className,
}: {
  sections: SettingsSection[];
  active: string;
  header?: ReactNode;
  className?: string;
}) {
  const groups = [...new Set(sections.map((s) => s.group))];
  return (
    <nav
      aria-label="Settings sections"
      className={cn("flex flex-col gap-4 rounded-xl border bg-card p-3 shadow-island lg:sticky lg:top-16", className)}
    >
      {header}
      {groups.map((group) => (
        <div key={group} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">{group}</p>
          {sections
            .filter((s) => s.group === group)
            .map((s) => {
              const isActive = s.id === active;
              return (
                <Link
                  key={s.id}
                  to="/settings"
                  search={{ tab: s.id }}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative flex h-9 items-center gap-2.5 rounded-full px-3 text-sm transition-colors duration-300 focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none",
                    isActive ? "font-medium text-foreground" : "text-foreground/80 hover:bg-muted hover:text-foreground",
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="settings-nav-active"
                      aria-hidden
                      transition={{ type: "spring", stiffness: 400, damping: 30 }}
                      className="absolute inset-0 rounded-full bg-primary/10 ring-1 ring-primary/25 ring-inset"
                    />
                  )}
                  <s.icon
                    weight={isActive ? "fill" : "regular"}
                    className={cn("relative size-4 shrink-0", isActive ? "text-orange-700" : "text-muted-foreground")}
                  />
                  <span className="relative truncate">{s.label}</span>
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );
}
