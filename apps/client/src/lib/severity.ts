import { CircleIcon, InfoIcon, WarningCircleIcon, WarningIcon, type Icon } from "@phosphor-icons/react";
import { Severity, type ComplianceFinding } from "@/actions/contracts";
import type { ChipColor } from "@/components/base/badges/chip";
import { t } from "@/i18n";

/** Worst first. */
export const SEVERITY_ORDER: Severity[] = [
  Severity.CRITICAL,
  Severity.HIGH,
  Severity.MEDIUM,
  Severity.LOW,
  Severity.INFO,
];

/** DESIGN.md "Status and semantic colors": critical red, high orange, medium amber, low blue. */
export const SEVERITY_CHIP: Record<Severity, ChipColor> = {
  [Severity.CRITICAL]: "rose",
  [Severity.HIGH]: "orange",
  [Severity.MEDIUM]: "yellow",
  [Severity.LOW]: "blue",
  [Severity.INFO]: "gray",
};

/** DESIGN.md icon table: critical WarningCircle · high Warning · medium WarningCircle · low Circle · info Info. */
export const SEVERITY_ICON: Record<Severity, Icon> = {
  [Severity.CRITICAL]: WarningCircleIcon,
  [Severity.HIGH]: WarningIcon,
  [Severity.MEDIUM]: WarningCircleIcon,
  [Severity.LOW]: CircleIcon,
  [Severity.INFO]: InfoIcon,
};

// Getters: each label is read in the current language.
export const SEVERITY_LABEL: Record<Severity, string> = {
  get [Severity.CRITICAL]() { return t("severity.critical"); },
  get [Severity.HIGH]() { return t("severity.high"); },
  get [Severity.MEDIUM]() { return t("severity.medium"); },
  get [Severity.LOW]() { return t("severity.low"); },
  get [Severity.INFO]() { return t("severity.info"); },
};

const rank = (s: string) => {
  const i = SEVERITY_ORDER.indexOf(s.toLowerCase() as Severity);
  return i === -1 ? SEVERITY_ORDER.length : i;
};

export function bySeverity(a: ComplianceFinding, b: ComplianceFinding) {
  return rank(a.severity) - rank(b.severity);
}

export function worstOf(findings: ComplianceFinding[]): Severity | null {
  if (!findings.length) return null;
  return [...findings].sort(bySeverity)[0].severity.toLowerCase() as Severity;
}

export function countBySeverity(findings: ComplianceFinding[]) {
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) {
    const s = f.severity.toLowerCase() as Severity;
    if (s in counts) counts[s]++;
  }
  return counts;
}

/** "data_privacy" → "Data privacy" (sentence case, DESIGN.md voice). */
export function humanize(value: string) {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}
