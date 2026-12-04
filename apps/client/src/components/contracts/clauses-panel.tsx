import { useState } from "react";
import { format } from "date-fns";
import { FileMagnifyingGlassIcon, SealCheckIcon, SignatureIcon, SparkleIcon } from "@phosphor-icons/react";
import {
  ContractStatus,
  findingsForClause,
  type Clause,
  type ComplianceFinding,
  type ContractDocument as Contract,
} from "@/actions/contracts";
import { Chip } from "@/components/base/badges/chip";
import { SearchField } from "@/components/base/search-field/search-field";
import { Button } from "@/components/ui/button";
import { getStatusLabel } from "@/lib/contract-status";
import { humanize, SEVERITY_CHIP, SEVERITY_ICON, worstOf } from "@/lib/severity";
import { cx } from "@/utils/cx";

// The clauses the AI extracted, in the rail beside the original file: type,
// finding markers, and "Fix with AI" on flagged ones. Findings link here.

interface ClausesPanelProps {
  contract: Contract;
  /** Rings and scrolls to this clause (from a finding's "affected clause"). */
  highlightedClauseId: string | null;
  /** A clause's finding marker: show its findings. */
  onShowClauseFindings: (clauseId: string) => void;
  /** "Fix with AI" on a flagged clause (Copilot, real regenerate endpoint). */
  onFixClause: (clause: Clause) => void;
}

export function ClausesPanel({ contract, highlightedClauseId, onShowClauseFindings, onFixClause }: ClausesPanelProps) {
  const [query, setQuery] = useState("");
  const clauses = contract.clauses ?? [];
  const findings = contract.findings ?? contract.risks ?? [];

  if (clauses.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card px-6 py-10 text-center shadow-island">
        <FileMagnifyingGlassIcon aria-hidden className="size-6 text-muted-foreground" />
        <p className="max-w-64 text-sm text-pretty text-muted-foreground">
          {contract.status === ContractStatus.DRAFT
            ? "Clauses appear here once they've been extracted."
            : "No clauses were identified in this contract."}
        </p>
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const visible = q
    ? clauses.filter(
        (c) =>
          c.heading?.toLowerCase().includes(q) ||
          (c.content || c.text)?.toLowerCase().includes(q) ||
          c.type?.toLowerCase().includes(q)
      )
    : clauses;

  return (
    <div className="flex flex-col gap-3">
      {clauses.length > 5 && (
        <SearchField aria-label="Find a clause" placeholder="Find a clause…" value={query} onChange={setQuery} />
      )}
      {visible.map((clause, i) => (
        <ClauseCard
          key={clause.clause_id ?? `clause-${i}`}
          clause={clause}
          number={clauses.indexOf(clause) + 1}
          findings={findingsForClause(findings, clause.clause_id)}
          highlighted={!!clause.clause_id && clause.clause_id === highlightedClauseId}
          onShowFindings={onShowClauseFindings}
          onFix={onFixClause}
        />
      ))}
      {visible.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">No clause matches "{query}".</p>
      )}
    </div>
  );
}

function ClauseCard({
  clause,
  number,
  findings,
  highlighted,
  onShowFindings,
  onFix,
}: {
  clause: Clause;
  number: number;
  findings: ComplianceFinding[];
  highlighted: boolean;
  onShowFindings: (clauseId: string) => void;
  onFix: (clause: Clause) => void;
}) {
  const [open, setOpen] = useState(false);
  const worst = worstOf(findings);
  const Icon = worst ? SEVERITY_ICON[worst] : null;
  const text = clause.content || clause.text || "";
  return (
    <section
      id={clause.clause_id ? `clause-${clause.clause_id}` : undefined}
      className={cx(
        "scroll-mt-4 rounded-2xl border bg-card p-4 shadow-island transition-shadow duration-500",
        highlighted && "ring-2 ring-primary/50"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 text-sm font-semibold text-pretty" dir="auto">
          <span className="mr-1 text-muted-foreground tabular-nums">{number}.</span>
          {clause.heading || "Untitled clause"}
        </h4>
        {clause.type && <Chip color="soft" className="shrink-0">{humanize(clause.type)}</Chip>}
      </div>

      <p className={cx("mt-1.5 whitespace-pre-wrap text-sm text-muted-foreground", !open && "line-clamp-3")} dir="auto">
        {text}
      </p>
      {text.length > 180 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="mt-1 text-xs font-medium text-orange-700 hover:underline"
        >
          {open ? "Show less" : "Show the whole clause"}
        </button>
      )}

      {worst && Icon && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {clause.clause_id && (
            <button
              type="button"
              onClick={() => onShowFindings(clause.clause_id!)}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Show ${findings.length} finding${findings.length === 1 ? "" : "s"} for this clause`}
            >
              <Chip color={SEVERITY_CHIP[worst]} className="gap-1 hover:brightness-95">
                <Icon aria-hidden className="size-3.5" />
                <span className="tabular-nums">{findings.length}</span> finding{findings.length === 1 ? "" : "s"}
              </Chip>
            </button>
          )}
          <Button variant="outline" size="sm" onClick={() => onFix(clause)}>
            <SparkleIcon aria-hidden className="size-4 text-orange-700" />
            Fix with AI
          </Button>
        </div>
      )}
    </section>
  );
}

export function SignatureBlock({ contract }: { contract: Contract }) {
  const signature = contract.signature;
  if (signature) {
    return (
      <div className="flex items-center gap-4 rounded-2xl border border-green-500/30 bg-green-500/5 p-4 shadow-island">
        <SealCheckIcon aria-hidden weight="duotone" className="size-9 shrink-0 text-green-700" />
        <div>
          <p className="font-semibold">Signed by {signature.signer_name}</p>
          <p className="text-sm text-muted-foreground">
            {format(new Date(signature.signed_at), "d MMM yyyy 'at' HH:mm")} · Electronic signature
          </p>
        </div>
      </div>
    );
  }
  const ready = contract.status === ContractStatus.APPROVED;
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-dashed bg-card p-4">
      <SignatureIcon aria-hidden className="size-8 shrink-0 text-muted-foreground" />
      <div>
        <p className="font-semibold">{ready ? "Ready to sign" : "Not signed yet"}</p>
        <p className="text-sm text-muted-foreground">
          {ready
            ? "This contract is approved. Use Sign at the top of the page."
            : `Signing opens once the contract is approved. Current status: ${getStatusLabel(contract.status).toLowerCase()}.`}
        </p>
      </div>
    </div>
  );
}
