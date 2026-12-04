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
import { MarkdownPreview } from "@/components/editor/markdown-preview";
import { getStatusLabel } from "@/lib/contract-status";
import { humanize, SEVERITY_CHIP, SEVERITY_ICON, worstOf } from "@/lib/severity";
import { cx } from "@/utils/cx";

// The contract as a document (inspired by Oneflow's live preview): a paper
// sheet with a letterhead, numbered clauses carrying their type and AI finding
// markers, and the signature block at the end. Everything comes from the
// contract the backend returned.

interface ContractDocumentProps {
  contract: Contract;
  /** Rings and scrolls to this clause (from a finding's "affected clause"). */
  highlightedClauseId: string | null;
  /** A clause's finding marker: show its findings in the rail. */
  onShowClauseFindings: (clauseId: string) => void;
  /** "Fix with AI" on a flagged clause (Copilot, real regenerate endpoint). */
  onFixClause: (clause: Clause) => void;
}

export function ContractDocument({
  contract,
  highlightedClauseId,
  onShowClauseFindings,
  onFixClause,
}: ContractDocumentProps) {
  const [query, setQuery] = useState("");
  const clauses = contract.clauses ?? [];
  const findings = contract.findings ?? contract.risks ?? [];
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
    <article aria-label="Contract document" className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-island">
      <div aria-hidden className="h-1 bg-primary" />

      {/* Letterhead */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b bg-muted/40 px-6 py-6 sm:px-10">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">
            {contract.category || "Uncategorized"} · Version {contract.version || 1}
          </p>
          <h2 className="mt-1 font-title text-2xl font-bold text-balance wrap-anywhere" dir="auto">
            {contract.file_name || "Untitled contract"}
          </h2>
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <div className="flex gap-1">
              <dt>Created</dt>
              <dd className="text-foreground">{format(new Date(contract.created_at), "d MMM yyyy")}</dd>
            </div>
            <div className="flex gap-1">
              <dt>Updated</dt>
              <dd className="text-foreground">{format(new Date(contract.last_updated), "d MMM yyyy")}</dd>
            </div>
            {clauses.length > 0 && (
              <div className="flex gap-1">
                <dt>Clauses</dt>
                <dd className="text-foreground tabular-nums">{clauses.length}</dd>
              </div>
            )}
          </dl>
        </div>
        {clauses.length > 5 && (
          <SearchField
            aria-label="Find in this contract"
            placeholder="Find a clause…"
            value={query}
            onChange={setQuery}
            className="w-full sm:w-64"
          />
        )}
      </header>

      {/* Body */}
      {clauses.length > 0 ? (
        <div className="divide-y px-6 sm:px-10">
          {visible.map((clause, i) => (
            <ClauseSection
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
            <p className="py-12 text-center text-sm text-muted-foreground">No clause matches "{query}".</p>
          )}
        </div>
      ) : (
        <div className="px-6 py-6 sm:px-10">
          <p className="mb-4 flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
            <FileMagnifyingGlassIcon aria-hidden className="size-4 shrink-0" />
            {contract.status === ContractStatus.DRAFT
              ? "Clauses haven't been extracted yet. The full text is shown below."
              : "No clauses were identified in this contract. The full text is shown below."}
          </p>
          {contract.content?.trim() ? (
            <div dir="auto">
              <MarkdownPreview content={contract.content} />
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">This contract has no text yet.</p>
          )}
        </div>
      )}

      <SignatureBlock contract={contract} />
    </article>
  );
}

function ClauseSection({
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
  const worst = worstOf(findings);
  const Icon = worst ? SEVERITY_ICON[worst] : null;
  return (
    <section
      id={clause.clause_id ? `clause-${clause.clause_id}` : undefined}
      aria-labelledby={clause.clause_id ? `clause-title-${clause.clause_id}` : undefined}
      className={cx(
        "scroll-mt-28 py-6 transition-colors duration-500",
        clause.level === 2 && "pl-4 sm:pl-6",
        highlighted && "-mx-3 rounded-xl bg-primary/5 px-3 ring-2 ring-primary/40"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3
          id={clause.clause_id ? `clause-title-${clause.clause_id}` : undefined}
          className={cx("min-w-0 font-title font-semibold text-pretty", clause.level === 2 ? "text-sm" : "text-base")}
          dir="auto"
        >
          <span className="mr-1.5 text-muted-foreground tabular-nums">{number}.</span>
          {clause.heading || "Untitled clause"}
        </h3>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {clause.type && <Chip color="soft">{humanize(clause.type)}</Chip>}
          {worst && Icon && clause.clause_id && (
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
        </div>
      </div>

      <p className="mt-2 whitespace-pre-wrap text-[15px] leading-7 text-foreground/90" dir="auto">
        {clause.content || clause.text || ""}
      </p>

      {worst && (
        <Button variant="outline" size="sm" className="mt-3" onClick={() => onFix(clause)}>
          <SparkleIcon aria-hidden className="size-4 text-orange-700" />
          Fix with AI
        </Button>
      )}
    </section>
  );
}

function SignatureBlock({ contract }: { contract: Contract }) {
  const signature = contract.signature;
  if (signature) {
    return (
      <footer className="mx-6 mb-8 mt-2 flex items-center gap-4 rounded-xl border border-green-500/30 bg-green-500/5 p-5 sm:mx-10">
        <SealCheckIcon aria-hidden weight="duotone" className="size-9 shrink-0 text-green-700" />
        <div>
          <p className="font-semibold">Signed by {signature.signer_name}</p>
          <p className="text-sm text-muted-foreground">
            {format(new Date(signature.signed_at), "d MMM yyyy 'at' HH:mm")} · Electronic signature
          </p>
        </div>
      </footer>
    );
  }
  const ready = contract.status === ContractStatus.APPROVED;
  return (
    <footer className="mx-6 mb-8 mt-2 flex items-center gap-4 rounded-xl border border-dashed p-5 sm:mx-10">
      <SignatureIcon aria-hidden className="size-8 shrink-0 text-muted-foreground" />
      <div>
        <p className="font-semibold">{ready ? "Ready to sign" : "Not signed yet"}</p>
        <p className="text-sm text-muted-foreground">
          {ready
            ? "This contract is approved. Use Sign at the top of the page."
            : `Signing opens once the contract is approved. Current status: ${getStatusLabel(contract.status).toLowerCase()}.`}
        </p>
      </div>
    </footer>
  );
}
