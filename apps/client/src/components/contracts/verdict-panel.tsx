import { useState } from "react";
import { ShieldIcon } from "@phosphor-icons/react";
import type { ContractDocument, Severity } from "@/actions/contracts";
import { Chip } from "@/components/base/badges/chip";
import { cx } from "@/utils/cx";
import { countBySeverity, SEVERITY_CHIP, SEVERITY_ICON, SEVERITY_LABEL, SEVERITY_ORDER } from "@/lib/severity";

// The answer to "can I move this contract forward?", from what the compliance
// check returned: score (0–100), the AI's recommendation and summary, findings
// by severity, completeness and missing critical clauses. Nothing invented
// (PRD FR-AI-08): before the check runs, it says so.

function band(score: number) {
  if (score >= 90) return { label: "Excellent compliance", stroke: "stroke-green-600" };
  if (score >= 70) return { label: "Good compliance", stroke: "stroke-amber-500" };
  return { label: "Needs attention", stroke: "stroke-red-600" };
}

function ScoreRing({ score, small = false }: { score: number; small?: boolean }) {
  const r = 34;
  const circumference = 2 * Math.PI * r;
  const value = Math.max(0, Math.min(100, score));
  const { label, stroke } = band(value);
  return (
    <div className={cx("flex items-center", small ? "gap-3" : "gap-4")}>
      <div className={cx("relative shrink-0", small ? "size-14" : "size-24")}>
        <svg viewBox="0 0 80 80" className={cx("-rotate-90", small ? "size-14" : "size-24")} aria-hidden>
          <circle cx="40" cy="40" r={r} strokeWidth="7" className="fill-none stroke-muted" />
          <circle
            cx="40"
            cy="40"
            r={r}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - value / 100)}
            className={cx("fill-none transition-[stroke-dashoffset] duration-700 ease-out", stroke)}
          />
        </svg>
        <span className={cx("absolute inset-0 flex items-center justify-center font-title font-bold tabular-nums", small ? "text-lg" : "text-2xl")}>
          {Math.round(value)}
        </span>
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Compliance score</p>
        <p className="font-semibold">{label}</p>
      </div>
    </div>
  );
}

interface VerdictPanelProps {
  contract: ContractDocument;
  /** Clicking a severity count narrows the findings rail to it. */
  onSeverity: (severity: Severity) => void;
  /** Sized for the side column: the summary folded, so the document keeps the height. */
  compact?: boolean;
}

export function VerdictPanel({ contract, onSeverity, compact = false }: VerdictPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const score = contract.compliance_score;

  if (score == null) {
    return (
      <section className={cx("flex items-center gap-4 rounded-2xl border bg-card shadow-island", compact ? "p-4" : "p-5")}>
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted">
          <ShieldIcon aria-hidden className="size-5 text-muted-foreground" />
        </div>
        <div>
          <h2 className="font-semibold">Not checked yet</h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Run the compliance check to get a score, the AI's recommendation and findings by severity.
          </p>
        </div>
      </section>
    );
  }

  const findings = contract.findings ?? contract.risks ?? [];
  const counts = countBySeverity(findings);
  const missing = contract.metrics?.missing_critical_clauses ?? [];
  const completeness = contract.metrics?.completeness_score;
  const summary = contract.executive_summary?.trim();
  const recommendation = contract.recommendation?.trim();
  const chips = (
    <div className="flex flex-wrap items-center gap-1.5">
      {findings.length === 0 ? (
        <Chip color="lime">No findings</Chip>
      ) : (
        SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => {
          const Icon = SEVERITY_ICON[s];
          return (
            <button
              key={s}
              type="button"
              onClick={() => onSeverity(s)}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Show ${counts[s]} ${SEVERITY_LABEL[s].toLowerCase()} findings`}
            >
              <Chip color={SEVERITY_CHIP[s]} className="gap-1 hover:brightness-95">
                <Icon aria-hidden className="size-3.5" />
                <span className="tabular-nums">{counts[s]}</span> {SEVERITY_LABEL[s].toLowerCase()}
              </Chip>
            </button>
          );
        })
      )}
      {completeness != null && (
        <Chip color="soft">
          Completeness <span className="ms-1 tabular-nums">{Math.round(completeness)}%</span>
        </Chip>
      )}
    </div>
  );

  if (compact) {
    return (
      <section aria-label="Compliance verdict" className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-island">
        <ScoreRing score={score} small />
        {recommendation && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <span className="text-[11px] font-medium text-muted-foreground">AI recommendation</span>
            <span className={cx("block text-sm font-semibold text-pretty", !expanded && "line-clamp-3")} dir="auto">
              {recommendation}
            </span>
          </button>
        )}
        {summary && (
          <details className="group text-sm">
            <summary className="cursor-pointer list-none font-medium text-orange-700 hover:underline">
              <span className="group-open:hidden">Read the summary</span>
              <span className="hidden group-open:inline">Hide the summary</span>
            </summary>
            <p className="mt-1.5 text-pretty text-muted-foreground" dir="auto">{summary}</p>
          </details>
        )}
        {chips}
        {missing.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              {missing.length} missing critical clause{missing.length === 1 ? "" : "s"}
            </summary>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {missing.map((m) => <Chip key={m} color="yellow">{m}</Chip>)}
            </div>
          </details>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Compliance verdict"
      className="grid gap-6 rounded-2xl border bg-card p-5 shadow-island sm:p-6 md:grid-cols-[auto_minmax(0,1fr)]"
    >
      <ScoreRing score={score} />

      <div className="flex min-w-0 flex-col gap-3">
        {recommendation && (
          <div>
            <p className="text-xs font-medium text-muted-foreground">AI recommendation</p>
            <p className="font-semibold text-pretty" dir="auto">
              {recommendation}
            </p>
          </div>
        )}
        {summary && (
          <div className="max-w-prose">
            <p className={cx("text-sm text-pretty text-muted-foreground", !expanded && "line-clamp-3")} dir="auto">
              {summary}
            </p>
            {summary.length > 240 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="mt-1 text-sm font-medium text-orange-700 hover:underline"
              >
                {expanded ? "Show less" : "Read the full summary"}
              </button>
            )}
          </div>
        )}

        {chips}

        {missing.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">Missing critical clauses:</span>
            {missing.map((m) => (
              <Chip key={m} color="yellow">
                {m}
              </Chip>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
