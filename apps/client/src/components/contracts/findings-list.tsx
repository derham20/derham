import { useState } from "react";
import { ArrowRightIcon, CaretDownIcon, ShieldCheckIcon, XIcon } from "@phosphor-icons/react";
import type { ComplianceFinding, Severity } from "@/actions/contracts";
import { Chip } from "@/components/base/badges/chip";
import { bySeverity, countBySeverity, humanize, SEVERITY_CHIP, SEVERITY_ICON, SEVERITY_LABEL, SEVERITY_ORDER } from "@/lib/severity";
import { cx } from "@/utils/cx";

interface FindingsListProps {
  findings: ComplianceFinding[];
  /** False until the compliance check has run: no findings means "not checked", not "clean". */
  checked: boolean;
  severity: Severity | null;
  onSeverityChange: (severity: Severity | null) => void;
  /** Set from a clause's marker in the document: only that clause's findings. */
  clauseId: string | null;
  clauseLabel?: string;
  onClearClause: () => void;
  onNavigateToClause: (clauseId: string) => void;
}

export function FindingsList({
  findings,
  checked,
  severity,
  onSeverityChange,
  clauseId,
  clauseLabel,
  onClearClause,
  onNavigateToClause,
}: FindingsListProps) {
  if (!checked) {
    return <Empty text="Findings appear here once the compliance check has run." />;
  }
  if (findings.length === 0) {
    return (
      <Empty
        icon
        text="The compliance check found nothing to flag in this contract."
      />
    );
  }

  const counts = countBySeverity(findings);
  const scoped = clauseId ? findings.filter((f) => f.affected_clauses.some((a) => a.clause_id === clauseId)) : findings;
  // Copy before sorting: `findings` is the query cache's array.
  const visible = (severity ? scoped.filter((f) => f.severity.toLowerCase() === severity) : [...scoped]).sort(bySeverity);

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Filter by severity" className="flex flex-wrap gap-1.5">
        <FilterChip active={!severity} onClick={() => onSeverityChange(null)}>
          All <span className="tabular-nums">{findings.length}</span>
        </FilterChip>
        {SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <FilterChip key={s} active={severity === s} onClick={() => onSeverityChange(severity === s ? null : s)}>
            {SEVERITY_LABEL[s]} <span className="tabular-nums">{counts[s]}</span>
          </FilterChip>
        ))}
      </div>

      {clauseId && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
          <span className="min-w-0 truncate">
            Findings for <span className="font-medium">{clauseLabel || "this clause"}</span>
          </span>
          <button
            type="button"
            onClick={onClearClause}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-orange-700 hover:underline"
          >
            <XIcon aria-hidden className="size-3.5" />
            Show all
          </button>
        </div>
      )}

      {visible.map((f) => (
        <FindingCard key={f.finding_id} finding={f} onNavigateToClause={onNavigateToClause} />
      ))}
      {visible.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">No findings match this filter.</p>
      )}
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-foreground bg-foreground text-background" : "bg-card text-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

function Empty({ text, icon = false }: { text: string; icon?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card px-6 py-10 text-center shadow-island">
      {icon && (
        <div className="flex size-10 items-center justify-center rounded-full bg-green-500/10">
          <ShieldCheckIcon aria-hidden className="size-5 text-green-700" />
        </div>
      )}
      <p className="max-w-64 text-sm text-pretty text-muted-foreground">{text}</p>
    </div>
  );
}

function FindingCard({
  finding,
  onNavigateToClause,
}: {
  finding: ComplianceFinding;
  onNavigateToClause: (clauseId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const severity = finding.severity.toLowerCase() as Severity;
  const Icon = SEVERITY_ICON[severity] ?? SEVERITY_ICON.info;
  const detailsId = `finding-${finding.finding_id}-details`;
  const actions = [...(finding.remediation_actions ?? [])].sort((a, b) => a.priority - b.priority);
  const hasDetails = !!(finding.policy_violations?.length || actions.length || finding.business_consequence);

  return (
    <div className="rounded-2xl border bg-card p-4 shadow-island">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip color={SEVERITY_CHIP[severity] ?? "gray"} className="gap-1">
            <Icon aria-hidden className="size-3.5" />
            {SEVERITY_LABEL[severity] ?? humanize(finding.severity)}
          </Chip>
          <span className="text-xs text-muted-foreground">{humanize(finding.domain)}</span>
        </div>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {Math.round(finding.confidence_score * 100)}% sure
        </span>
      </div>

      <h4 className="mt-2 text-sm font-semibold text-pretty" dir="auto">
        {finding.title}
      </h4>
      <p className={cx("mt-1 text-sm text-pretty text-muted-foreground", !open && "line-clamp-2")} dir="auto">
        {finding.description}
      </p>

      {finding.affected_clauses?.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {finding.affected_clauses.map((c) => (
            <li key={c.clause_id}>
              <button
                type="button"
                onClick={() => onNavigateToClause(c.clause_id)}
                className="inline-flex max-w-full items-center gap-1 text-start text-sm font-medium text-orange-700 hover:underline"
              >
                <ArrowRightIcon aria-hidden className="rtl:-scale-x-100 size-3.5 shrink-0" />
                <span className="truncate">{c.heading || `Clause ${c.clause_id}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {hasDetails && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((v) => !v)}
          className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <CaretDownIcon aria-hidden className={cx("size-3.5 transition-transform", open && "rotate-180")} />
          {open ? "Hide details" : "Policies, fixes and impact"}
        </button>
      )}

      {open && (
        <div id={detailsId} className="mt-3 flex flex-col gap-3 border-t pt-3 text-sm">
          {finding.policy_violations?.length > 0 && (
            <Detail title="Policies breached">
              {finding.policy_violations.map((v, i) => (
                <li key={i}>
                  <span className="font-medium">{v.policy_name}</span>
                  <span className="text-muted-foreground"> · {v.requirement}</span>
                </li>
              ))}
            </Detail>
          )}
          {actions.length > 0 && (
            <Detail title="What to do">
              {actions.map((a, i) => (
                <li key={i}>
                  <span className="font-medium">{humanize(a.action_type)}</span>
                  <span className="text-muted-foreground"> · {a.description}</span>
                </li>
              ))}
            </Detail>
          )}
          {finding.business_consequence && (
            <Detail title="Business impact">
              <li className="text-muted-foreground">{finding.business_consequence}</li>
            </Detail>
          )}
        </div>
      )}
    </div>
  );
}

function Detail({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="flex flex-col gap-1" dir="auto">
        {children}
      </ul>
    </div>
  );
}
