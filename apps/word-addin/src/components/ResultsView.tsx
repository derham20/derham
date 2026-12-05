import { useState } from "react";
import {
  ArrowsClockwiseIcon,
  ArrowRightIcon,
  ArrowSquareOutIcon,
  CaretDownIcon,
  CheckCircleIcon,
  LinkBreakIcon,
  MapPinIcon,
  ShieldCheckIcon,
  SparkleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { WEB_APP_URL } from "@/actions/api";
import type { AffectedClause, Clause, ComplianceFinding, ContractDocument, Severity } from "@/actions/contracts";
import { useAiActionsDisabled } from "@/actions/health";
import { Button, Chip, IslandCard, SectionLabel } from "@/components/ui/primitives";
import {
  bySeverity,
  countBySeverity,
  humanize,
  SEVERITY_CHIP,
  SEVERITY_ICON,
  SEVERITY_LABEL,
  SEVERITY_ORDER,
} from "@/lib/severity";
import { cn } from "@/lib/utils";

interface ResultsViewProps {
  contract: ContractDocument;
  isWordHost: boolean;
  appliedClauseIds: string[];
  locatingFindingId: string | null;
  locateWarning: { findingId: string; message: string } | null;
  regeneratingClauseId: string | null;
  reanalyzing: boolean;
  onLocateClause: (findingId: string, clause: AffectedClause, clauseObj?: Clause) => void;
  onRegenerate: (clause: Clause, finding: ComplianceFinding) => void;
  onDraftInChat: (finding: ComplianceFinding) => void;
  onReanalyze: () => void;
  onUnlink: () => void;
}

function scoreTone(score: number | null | undefined): {
  badge: "lime" | "yellow" | "rose" | "gray";
  label: string;
} {
  if (score == null) return { badge: "gray", label: "Not scored" };
  if (score >= 80) return { badge: "lime", label: "Strong compliance" };
  if (score >= 60) return { badge: "yellow", label: "Needs review" };
  return { badge: "rose", label: "High risk" };
}

export function ResultsView({
  contract,
  isWordHost,
  appliedClauseIds,
  locatingFindingId,
  locateWarning,
  regeneratingClauseId,
  reanalyzing,
  onLocateClause,
  onRegenerate,
  onDraftInChat,
  onReanalyze,
  onUnlink,
}: ResultsViewProps) {
  const [severityFilter, setSeverityFilter] = useState<Severity | null>(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);

  const { disabled: aiDisabled, reason: aiDisabledReason } = useAiActionsDisabled();

  const clauses = contract.clauses ?? [];
  const findings = contract.findings ?? contract.risks ?? [];
  const counts = countBySeverity(findings);
  const sortedFindings = [...findings].sort(bySeverity);
  const visibleFindings = severityFilter
    ? sortedFindings.filter((f) => f.severity.toLowerCase() === severityFilter)
    : sortedFindings;

  const clauseById = new Map<string, Clause>();
  for (const c of clauses) {
    if (c.clause_id) clauseById.set(c.clause_id, c);
  }

  const score = contract.compliance_score ?? contract.metrics?.overall_score ?? null;
  const tone = scoreTone(score);
  const hasLocalWordEdits = appliedClauseIds.length > 0 || contract.compliance.status === "stale";

  return (
    <div className="space-y-3 p-3">
      {/* Score & Executive Summary */}
      <IslandCard className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                Compliance score
              </span>
              <Chip color="gray" className="px-1.5 py-0 text-[10px]">
                v{contract.version}
              </Chip>
            </div>
            <p className="mt-0.5 truncate text-xs font-medium text-foreground" dir="auto" title={contract.file_name}>
              {contract.file_name}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <div className="font-title text-2xl font-bold leading-none text-foreground tabular-nums">
              {score != null ? Math.round(score) : "—"}
              <span className="text-xs font-normal text-muted-foreground">/100</span>
            </div>
            <Chip color={tone.badge} className="mt-1">
              {tone.label}
            </Chip>
          </div>
        </div>

        {hasLocalWordEdits && (
          <div className="flex items-start gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-2 text-[11px] leading-snug text-orange-900">
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0 text-orange-700" />
            <span>
              {appliedClauseIds.length > 0
                ? "Track Changes applied in Word. Click Re-analyze to sync edits and refresh your score."
                : "Clauses changed since the last compliance check. Re-analyze to refresh findings."}
            </span>
          </div>
        )}

        {contract.executive_summary && (
          <div className="space-y-1 border-t border-neutral-100 pt-2">
            <p
              className={cn(
                "text-xs leading-relaxed text-muted-foreground",
                !summaryExpanded && "line-clamp-3"
              )}
              dir="auto"
            >
              {contract.executive_summary}
            </p>
            {contract.executive_summary.length > 140 && (
              <button
                type="button"
                onClick={() => setSummaryExpanded((v) => !v)}
                className="text-[11px] font-medium text-orange-700 hover:underline"
              >
                {summaryExpanded ? "Show less" : "Read summary"}
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 pt-0.5">
          <Button
            size="sm"
            onClick={onReanalyze}
            disabled={reanalyzing || aiDisabled}
            disabledReason={aiDisabled ? aiDisabledReason : undefined}
            className="flex-1"
          >
            <ArrowsClockwiseIcon className={cn("size-3.5", reanalyzing && "animate-spin")} />
            {reanalyzing ? "Syncing…" : "Re-analyze"}
          </Button>
          <a
            href={`${WEB_APP_URL}/contracts/${contract._id}`}
            target="_blank"
            rel="noreferrer"
            title="Approve, sign, or view full history in Derham Web"
            className="inline-flex h-8 items-center gap-1 rounded-full border border-neutral-200 bg-white px-2.5 text-xs font-medium text-foreground hover:bg-neutral-100"
          >
            Web
            <ArrowSquareOutIcon className="size-3.5" />
          </a>
          <button
            type="button"
            onClick={onUnlink}
            title="Start a fresh analysis / change policies"
            aria-label="Reset analysis"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-muted-foreground hover:bg-neutral-100 hover:text-foreground"
          >
            <LinkBreakIcon className="size-3.5" />
          </button>
        </div>
      </IslandCard>

      {/* Findings Header & Severity Filters */}
      <div className="space-y-2">
        <SectionLabel right={<span className="text-[11px] text-muted-foreground tabular-nums">{findings.length} total</span>}>
          Findings
        </SectionLabel>

        {findings.length > 0 && (
          <div role="group" aria-label="Filter findings by severity" className="flex flex-wrap gap-1">
            <FilterPill active={!severityFilter} onClick={() => setSeverityFilter(null)}>
              All <span className="tabular-nums">{findings.length}</span>
            </FilterPill>
            {SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => (
              <FilterPill
                key={s}
                active={severityFilter === s}
                onClick={() => setSeverityFilter(severityFilter === s ? null : s)}
              >
                {SEVERITY_LABEL[s]} <span className="tabular-nums">{counts[s]}</span>
              </FilterPill>
            ))}
          </div>
        )}
      </div>

      {findings.length === 0 ? (
        <IslandCard className="flex flex-col items-center gap-2 py-6 text-center">
          <div className="flex size-9 items-center justify-center rounded-full bg-green-500/10 text-green-700">
            <ShieldCheckIcon weight="fill" className="size-5" />
          </div>
          <p className="text-xs text-muted-foreground">
            The compliance check found no policy or legal issues in this contract.
          </p>
        </IslandCard>
      ) : visibleFindings.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">No findings match this severity filter.</p>
      ) : (
        <div className="space-y-2.5">
          {visibleFindings.map((finding) => (
            <FindingCard
              key={finding.finding_id}
              finding={finding}
              clauseById={clauseById}
              isWordHost={isWordHost}
              appliedClauseIds={appliedClauseIds}
              isLocating={locatingFindingId === finding.finding_id}
              locateWarning={locateWarning?.findingId === finding.finding_id ? locateWarning.message : null}
              regeneratingClauseId={regeneratingClauseId}
              aiDisabled={aiDisabled}
              aiDisabledReason={aiDisabledReason}
              onLocateClause={(affected, clauseObj) => onLocateClause(finding.finding_id, affected, clauseObj)}
              onRegenerate={(clause) => onRegenerate(clause, finding)}
              onDraftInChat={() => onDraftInChat(finding)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
        active ? "border-foreground bg-foreground text-background" : "border-neutral-200 bg-white text-foreground hover:bg-neutral-100"
      )}
    >
      {children}
    </button>
  );
}

function FindingCard({
  finding,
  clauseById,
  isWordHost,
  appliedClauseIds,
  isLocating,
  locateWarning,
  regeneratingClauseId,
  aiDisabled,
  aiDisabledReason,
  onLocateClause,
  onRegenerate,
  onDraftInChat,
}: {
  finding: ComplianceFinding;
  clauseById: Map<string, Clause>;
  isWordHost: boolean;
  appliedClauseIds: string[];
  isLocating: boolean;
  locateWarning: string | null;
  regeneratingClauseId: string | null;
  aiDisabled: boolean;
  aiDisabledReason?: string;
  onLocateClause: (affected: AffectedClause, clauseObj?: Clause) => void;
  onRegenerate: (clause: Clause) => void;
  onDraftInChat: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const severity = finding.severity.toLowerCase() as Severity;
  const Icon = SEVERITY_ICON[severity] ?? SEVERITY_ICON.info;
  const affected = finding.affected_clauses ?? [];
  const primaryAffected = affected[0];
  const primaryClause = primaryAffected ? clauseById.get(primaryAffected.clause_id) : undefined;
  const isApplied = primaryAffected ? appliedClauseIds.includes(primaryAffected.clause_id) : false;
  const isRegenerating = !!primaryAffected && regeneratingClauseId === primaryAffected.clause_id;

  const actions = [...(finding.remediation_actions ?? [])].sort((a, b) => a.priority - b.priority);
  const hasDetails = !!(finding.policy_violations?.length || actions.length || finding.business_consequence);

  return (
    <IslandCard className="space-y-2 p-3">
      <div className="flex items-start justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <Chip color={SEVERITY_CHIP[severity] ?? "gray"}>
            <Icon className="size-3" />
            {SEVERITY_LABEL[severity] ?? humanize(finding.severity)}
          </Chip>
          <Chip color="gray">{humanize(finding.finding_type)}</Chip>
        </div>
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
          {Math.round(finding.confidence_score * 100)}%
        </span>
      </div>

      <button
        type="button"
        onClick={() => {
          if (primaryAffected) onLocateClause(primaryAffected, primaryClause);
        }}
        disabled={!primaryAffected || !isWordHost}
        title={
          !primaryAffected
            ? undefined
            : !isWordHost
              ? "Open in Microsoft Word to highlight clause"
              : "Click to highlight this clause in Word"
        }
        className={cn(
          "block w-full text-left",
          primaryAffected && isWordHost && "group cursor-pointer"
        )}
      >
        <h3
          className={cn(
            "text-xs font-semibold leading-snug text-foreground",
            primaryAffected && isWordHost && "group-hover:text-orange-700"
          )}
          dir="auto"
        >
          {finding.title}
        </h3>
      </button>

      <p className={cn("text-xs leading-relaxed text-muted-foreground", !expanded && "line-clamp-3")} dir="auto">
        {finding.description}
      </p>

      {affected.length > 0 && (
        <div className="space-y-1">
          {affected.map((item) => {
            const clauseObj = clauseById.get(item.clause_id);
            return (
              <button
                key={item.clause_id}
                type="button"
                disabled={!isWordHost || isLocating}
                onClick={() => onLocateClause(item, clauseObj)}
                title={isWordHost ? "Locate & select clause in Word" : "Requires Microsoft Word"}
                className="inline-flex max-w-full items-center gap-1 text-left text-[11px] font-medium text-orange-700 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
              >
                <MapPinIcon className="size-3 shrink-0" />
                <span className="truncate">{item.heading || clauseObj?.heading || `Clause ${item.clause_id}`}</span>
                <ArrowRightIcon className="size-2.5 shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {locateWarning && (
        <div
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900"
        >
          {locateWarning}
        </div>
      )}

      {isApplied && (
        <div className="inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-[11px] font-medium text-green-700">
          <CheckCircleIcon weight="fill" className="size-3" />
          Applied in Word (Track Changes)
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            <CaretDownIcon className={cn("size-3 transition-transform", expanded && "rotate-180")} />
            {expanded ? "Hide details" : "Details"}
          </button>
        ) : (
          <span />
        )}

        {primaryClause ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onRegenerate(primaryClause)}
            disabled={isRegenerating || aiDisabled}
            disabledReason={aiDisabled ? aiDisabledReason : undefined}
          >
            <SparkleIcon className="size-3" />
            {isRegenerating ? "Drafting…" : isApplied ? "Regenerate again" : "Regenerate"}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            onClick={onDraftInChat}
            disabled={aiDisabled}
            disabledReason={aiDisabled ? aiDisabledReason : undefined}
          >
            <SparkleIcon className="size-3" />
            Draft in Chat
          </Button>
        )}
      </div>

      {expanded && hasDetails && (
        <div className="space-y-2 border-t border-neutral-100 pt-2 text-[11px]">
          {finding.policy_violations?.length > 0 && (
            <div>
              <div className="font-semibold text-foreground">Policies breached</div>
              <ul className="mt-0.5 space-y-1 text-muted-foreground" dir="auto">
                {finding.policy_violations.map((v, idx) => (
                  <li key={idx}>
                    <span className="font-medium text-foreground">{v.policy_name}:</span> {v.requirement}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {actions.length > 0 && (
            <div>
              <div className="font-semibold text-foreground">Recommended fix</div>
              <ul className="mt-0.5 space-y-1 text-muted-foreground" dir="auto">
                {actions.map((a, idx) => (
                  <li key={idx}>• {a.description}</li>
                ))}
              </ul>
            </div>
          )}
          {finding.business_consequence && (
            <div>
              <div className="font-semibold text-foreground">Business impact</div>
              <p className="mt-0.5 text-muted-foreground" dir="auto">
                {finding.business_consequence}
              </p>
            </div>
          )}
        </div>
      )}
    </IslandCard>
  );
}
