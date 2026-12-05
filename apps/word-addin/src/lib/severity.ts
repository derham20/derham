import { CircleIcon, InfoIcon, WarningCircleIcon, WarningIcon, type Icon } from "@phosphor-icons/react";
import { Severity, type ComplianceFinding } from "@/actions/contracts";

export type ChipColor = "orange" | "lime" | "rose" | "yellow" | "blue" | "gray";

export const SEVERITY_ORDER: Severity[] = [
  Severity.CRITICAL,
  Severity.HIGH,
  Severity.MEDIUM,
  Severity.LOW,
  Severity.INFO,
];

export const SEVERITY_CHIP: Record<Severity, ChipColor> = {
  [Severity.CRITICAL]: "rose",
  [Severity.HIGH]: "orange",
  [Severity.MEDIUM]: "yellow",
  [Severity.LOW]: "blue",
  [Severity.INFO]: "gray",
};

export const SEVERITY_ICON: Record<Severity, Icon> = {
  [Severity.CRITICAL]: WarningCircleIcon,
  [Severity.HIGH]: WarningIcon,
  [Severity.MEDIUM]: WarningCircleIcon,
  [Severity.LOW]: CircleIcon,
  [Severity.INFO]: InfoIcon,
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  [Severity.CRITICAL]: "Critical",
  [Severity.HIGH]: "High",
  [Severity.MEDIUM]: "Medium",
  [Severity.LOW]: "Low",
  [Severity.INFO]: "Info",
};

function rank(severity: string): number {
  const index = SEVERITY_ORDER.indexOf(severity.toLowerCase() as Severity);
  return index === -1 ? SEVERITY_ORDER.length : index;
}

export function bySeverity(a: ComplianceFinding, b: ComplianceFinding): number {
  return rank(a.severity) - rank(b.severity);
}

export function countBySeverity(findings: ComplianceFinding[]): Record<Severity, number> {
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) {
    const s = f.severity.toLowerCase() as Severity;
    if (s in counts) counts[s]++;
  }
  return counts;
}

export function humanize(value: string): string {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}
