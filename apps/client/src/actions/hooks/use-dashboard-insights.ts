import { useQuery } from "@tanstack/react-query";
import {
  contractActions,
  ContractStatus,
  Severity,
  type ContractDocument,
} from "../contracts";
import { contractKeys } from "./use-contracts";

// Dashboard KPIs, computed in the browser from the org's contracts until the
// backend ships GET /contracts/insights (issue #21, same definitions). When it
// lands, only this file changes. Every number comes from stored pipeline
// output: nothing is inferred (FR-PIPE-08).

const PAGE = 100; // backend max per request
const MAX_PAGES = 10; // demo scale; past 1000 contracts this needs #21

const SEVERITY_RANK: Record<Severity, number> = {
  [Severity.CRITICAL]: 4,
  [Severity.HIGH]: 3,
  [Severity.MEDIUM]: 2,
  [Severity.LOW]: 1,
  [Severity.INFO]: 0,
};

export type AttentionReason = "risk" | "review" | "processing";

export interface DashboardInsights {
  total: number;
  needsAttention: ContractDocument[];
  awaitingReview: ContractDocument[];
  processingIssues: ContractDocument[];
  /** Every contract, most recently updated first ("Last contracts" table). */
  all: ContractDocument[];
  /** When each treated contract's compliance check finished ("Contracts treated" chart). */
  treatedDates: Date[];
  /** When each signed contract was signed ("Contracts closed" grid). */
  closedDates: Date[];
  avgComplianceScore: number | null;
  scoreBands: { low: number; medium: number; high: number };
  criticalCount: number;
}

const findingsOf = (c: ContractDocument) => c.findings ?? c.risks ?? [];

/** Highest severity among a contract's stored findings, or null if none. */
export function worstSeverity(c: ContractDocument): Severity | null {
  let worst: Severity | null = null;
  for (const f of findingsOf(c)) {
    if (worst === null || SEVERITY_RANK[f.severity] > SEVERITY_RANK[worst]) worst = f.severity;
  }
  return worst;
}

const isOpen = (c: ContractDocument) =>
  c.status === ContractStatus.DRAFT || c.status === ContractStatus.UNDER_REVIEW;

export const hasProcessingIssue = (c: ContractDocument) =>
  c.status === ContractStatus.PROCESSING_FAILED ||
  [c.extraction?.status, c.compliance?.status].some((s) => s === "failed" || s === "stale");

export function computeInsights(contracts: ContractDocument[]): DashboardInsights {
  const byNewest = [...contracts].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  const live = byNewest.filter((c) => c.status !== ContractStatus.REJECTED);

  const needsAttention = live
    .filter((c) => {
      const w = worstSeverity(c);
      return isOpen(c) && (w === Severity.CRITICAL || w === Severity.HIGH);
    })
    .sort((a, b) => SEVERITY_RANK[worstSeverity(b)!] - SEVERITY_RANK[worstSeverity(a)!]);

  const scores = live
    .map((c) => c.compliance_score)
    .filter((s): s is number => typeof s === "number");

  return {
    total: contracts.length,
    needsAttention,
    awaitingReview: byNewest.filter((c) => c.status === ContractStatus.UNDER_REVIEW),
    processingIssues: byNewest.filter(hasProcessingIssue),
    all: [...contracts].sort(
      (a, b) => new Date(b.last_updated).getTime() - new Date(a.last_updated).getTime(),
    ),
    // "Treated" = the compliance stage really finished (FR-PIPE-08); its
    // updated_at is when that last run completed.
    treatedDates: contracts
      .filter((c) => c.compliance?.status === "done" && c.compliance.updated_at)
      .map((c) => new Date(c.compliance.updated_at)),
    closedDates: contracts
      .filter((c) => c.status === ContractStatus.SIGNED && c.signature?.signed_at)
      .map((c) => new Date(c.signature!.signed_at)),
    avgComplianceScore: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    scoreBands: {
      low: scores.filter((s) => s < 50).length,
      medium: scores.filter((s) => s >= 50 && s <= 80).length,
      high: scores.filter((s) => s > 80).length,
    },
    criticalCount: needsAttention.filter((c) => worstSeverity(c) === Severity.CRITICAL).length,
  };
}

async function fetchAllContracts(): Promise<ContractDocument[]> {
  const all: ContractDocument[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await contractActions.listContracts({ skip: page * PAGE, limit: PAGE });
    all.push(...batch);
    if (batch.length < PAGE) break;
  }
  return all;
}

// Under lists() so every contract mutation that invalidates lists refreshes it.
const allContractsKey = [...contractKeys.lists(), "all"] as const;

/** Every contract of the org (paged fetch), shared by the dashboard and the contracts list. */
export function useAllContracts() {
  return useQuery({ queryKey: allContractsKey, queryFn: fetchAllContracts });
}

export function useDashboardInsights() {
  return useQuery({ queryKey: allContractsKey, queryFn: fetchAllContracts, select: computeInsights });
}
