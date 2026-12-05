import { extractErrorMessage } from "@/actions/api";
import { ClauseChecks } from "@/components/contracts/clause-checks";
import { Select, SelectItem } from "@/components/base/select/select";
import { useRef, useState, type ReactNode } from "react";
import { useKeyFactReveal } from "@/hooks/use-key-fact-reveal";
import { format, formatDistanceToNowStrict } from "@/lib/dates";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircleIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  NotePencilIcon,
  PencilSimpleIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  SignatureIcon,
  SparkleIcon,
} from "@phosphor-icons/react";
import {
  contractActions,
  ContractStatus,
  DOCUMENT_TYPES,
  findingsForClause,
  Severity,
  type Clause,
  type ClauseRequest,
  type ComplianceFinding,
  type ContractDocument,
  type KeyField,
  type RuleCheck,
} from "@/actions/contracts";
import {
  contractKeys,
  useContractVersion,
  useContractVersions,
  useOriginalFile,
  useUpdateClause,
} from "@/actions/hooks/use-contracts";
import { getVersionConflict } from "@/actions/api";
import { organizationsActions } from "@/actions/organizations";
import { Chip } from "@/components/base/badges/chip";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Button } from "@/components/ui/button";
import { MarkdownPreview } from "@/components/editor/markdown-preview";
import { RichDocumentView } from "@/components/editor/rich-document-view";
import { downloadOriginal, OriginalFilePages } from "@/components/contracts/original-file-preview";
import { editLockReason, getStatusLabel } from "@/lib/contract-status";
import { humanize, SEVERITY_CHIP, SEVERITY_ICON, worstOf } from "@/lib/severity";
import { cx } from "@/utils/cx";

// The contract as a live document, after FlowContract's editor: a grey desk
// with a toolbar, an A4 sheet with a letterhead, numbered sections you can
// edit in place (PATCH /contract/{id}/clauses/{clause_id}), the signature
// block and a page footer. "Original file" swaps the sheet for the upload.

interface ContractSheetProps {
  contract: ContractDocument;
  /** A past version to show instead of the latest (read-only); null: the latest. */
  viewedVersion?: number | null;
  onViewVersion?: (version: number) => void;
  highlightedClauseId: string | null;
  onShowClauseFindings: (clauseId: string) => void;
  onFixClause: (clause: Clause) => void;
}

const reference = (id: string) => `DRH-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export function ContractSheet({
  contract, viewedVersion = null, onViewVersion, highlightedClauseId, onShowClauseFindings, onFixClause,
}: ContractSheetProps) {
  // The key facts, and their words to mark where they are in the document.
  const keyFacts = contract.profile?.key_fields ?? [];
  const highlights = keyFacts.filter((f) => f.excerpt).map((f) => ({ key: f.key, label: f.label, text: f.excerpt }));
  const queryClient = useQueryClient();
  const changeType = useMutation({
    mutationFn: (documentType: string) => contractActions.setDocumentType(contract._id, documentType),
    onSuccess: (_, documentType) => {
      toast.success(`Analysing it again as ${DOCUMENT_TYPES[documentType] ?? documentType}`);
      queryClient.invalidateQueries({ queryKey: contractKeys.detail(contract._id) });
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });
  const { data: versions } = useContractVersions(contract._id);
  const { data: past, isLoading: pastLoading, isError: pastError } = useContractVersion(contract._id, viewedVersion);
  const { data: members } = useQuery({ queryKey: ["org", "members"], queryFn: organizationsActions.getMembers });
  const nameOf = (id: string | null) =>
    (id && members?.find((m) => m.user_id === id)?.full_name) || "a former member";
  // "formatted": the document as it looks (fonts, colours, layout); "document": clause by clause, with the
  // analysis markers; "original": the uploaded file.
  const [view, setView] = useState<"formatted" | "document" | "original">("formatted");
  // Once the document is on screen, its key facts light up one after the other (again after a new analysis).
  const sheetRef = useRef<HTMLDivElement>(null);
  useKeyFactReveal(sheetRef, `${view}|${viewedVersion}|${contract.version}|${highlights.map((h) => h.text).join("|")}`);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const { data: file } = useOriginalFile(contract._id);
  // A jump to a clause (from a finding) needs the document view to land on.
  const [lastJump, setLastJump] = useState(highlightedClauseId);
  if (highlightedClauseId !== lastJump) {
    setLastJump(highlightedClauseId);
    if (highlightedClauseId && view !== "document") setView("document");
  }

  const clauses = contract.clauses ?? [];
  const findings = contract.findings ?? contract.risks ?? [];
  const canEditRole = !!org;
  const editBlockedReason = editLockReason(contract.status)
    ? editLockReason(contract.status)
    : !canEditRole
      ? "Join an organisation first"
      : undefined;

  const q = query.trim().toLowerCase();
  const visible = q
    ? clauses.filter(
        (c) =>
          c.heading?.toLowerCase().includes(q) ||
          (c.text || c.content)?.toLowerCase().includes(q) ||
          c.type?.toLowerCase().includes(q)
      )
    : clauses;

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border bg-[#E5E8EE] shadow-island">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card px-3 py-2">
        <SegmentedControl
          aria-label="Document view"
          selectedKeys={[view]}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next === "formatted" || next === "document" || next === "original") setView(next);
          }}
        >
          <SegmentedControlItem id="formatted">Formatted</SegmentedControlItem>
          <SegmentedControlItem id="document" isDisabled={viewedVersion !== null}>By clause</SegmentedControlItem>
          <SegmentedControlItem id="original">Original file</SegmentedControlItem>
        </SegmentedControl>
        <div className="flex flex-wrap items-center gap-2">
          {view === "formatted" && onViewVersion && (versions?.length ?? 0) > 1 && (
            <Select
              aria-label="Version"
              size="sm"
              selectedKey={String(viewedVersion ?? contract.version)}
              onSelectionChange={(key) => onViewVersion(Number(key))}
              triggerClassName="min-w-[10rem]"
            >
              {(versions ?? []).map((v) => (
                <SelectItem
                  key={v.version}
                  id={String(v.version)}
                  isDisabled={!v.kept && v.version !== contract.version}
                  textValue={`Version ${v.version}`}
                >
                  v{v.version}
                  {v.version === contract.version ? " · latest" : ` · ${nameOf(v.author_id)}`}
                </SelectItem>
              ))}
            </Select>
          )}
          {view === "document" && clauses.length > 5 && (
            <SearchField
              aria-label="Find a clause"
              placeholder="Find a clause…"
              value={query}
              onChange={setQuery}
              size="small"
              className="w-48"
            />
          )}
          {file && (
            <Button variant="outline" size="sm" onClick={() => downloadOriginal(file, contract.file_name || "contract")}>
              <DownloadSimpleIcon aria-hidden className="size-4" />
              Original
            </Button>
          )}
        </div>
      </div>

      <div ref={sheetRef} className="max-h-[80dvh] overflow-y-auto p-3 sm:p-6 lg:max-h-[calc(100dvh-9rem)]">
        {view === "original" ? (
          <OriginalFilePages contractId={contract._id} contract={contract} />
        ) : (
          /* A4 sheet */
          <div className="paper mx-auto max-w-[820px] rounded-sm bg-white shadow-md ring-1 ring-slate-300/80">
            {/* Letterhead */}
            <div className="border-b border-slate-200 px-6 pt-8 pb-6 sm:px-12">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-semibold tracking-wider text-orange-700 uppercase">
                  <SparkleIcon aria-hidden weight="fill" className="size-3.5" />
                  Derham contract
                </span>
                <span className="font-mono">Ref: {reference(contract._id)}</span>
              </div>
              <h3 className="mt-3 font-title text-2xl font-bold tracking-tight text-balance text-slate-900 wrap-anywhere" dir="auto">
                {contract.file_name || "Untitled contract"}
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-700 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-[11px] font-medium tracking-wide text-slate-500 uppercase">Document type</p>
                  <Select
                    aria-label="Document type"
                    size="sm"
                    selectedKey={contract.document_type ?? null}
                    placeholder="Not analysed yet"
                    isDisabled={changeType.isPending}
                    onSelectionChange={(key) => key && key !== contract.document_type && changeType.mutate(String(key))}
                    triggerClassName="mt-0.5 bg-white"
                  >
                    {Object.entries(DOCUMENT_TYPES).map(([id, label]) => (
                      <SelectItem key={id} id={id}>{label}</SelectItem>
                    ))}
                  </Select>
                </div>
                <LetterheadField label="Category" value={contract.category || "Uncategorized"} />
                <LetterheadField label="Status" value={`${getStatusLabel(contract.status)} · v${contract.version}`} />
                <LetterheadField label="Last updated" value={format(new Date(contract.last_updated), "d MMM yyyy")} />
              </div>
            </div>

            {/* Sections */}
            <div className="space-y-4 px-6 py-6 sm:px-12">
              {view === "formatted" && viewedVersion !== null ? (
                pastLoading ? (
                  <p className="py-10 text-center text-sm text-slate-500">Opening version {viewedVersion}…</p>
                ) : past ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      <span>
                        Version {past.version}, saved by <strong>{nameOf(past.author_id)}</strong>
                        {past.co_author_ids.length > 0 && ` with ${past.co_author_ids.map(nameOf).join(", ")}`} on{" "}
                        {format(new Date(past.created_at), "d MMM yyyy, HH:mm")}. Read-only.
                      </span>
                      {onViewVersion && (
                        <Button variant="outline" size="sm" onClick={() => onViewVersion(contract.version)}>
                          Back to latest
                        </Button>
                      )}
                    </div>
                    <RichDocumentView doc={past.content_doc} contractId={contract._id} />
                  </>
                ) : (
                  <p className="py-10 text-center text-sm text-slate-500">
                    {pastError ? "This version can't be opened." : ""}
                  </p>
                )
              ) : view === "formatted" ? (
                contract.content_doc && contract.content?.trim() ? (
                  <RichDocumentView doc={contract.content_doc} contractId={contract._id} highlights={highlights} />
                ) : (
                  <p className="py-10 text-center text-sm text-slate-500">This contract has no text yet.</p>
                )
              ) : clauses.length === 0 ? (
                contract.content?.trim() ? (
                  <div dir="auto" className="text-[15px] leading-7 text-slate-800">
                    <MarkdownPreview content={contract.content} />
                  </div>
                ) : (
                  <p className="py-10 text-center text-sm text-slate-500">This contract has no text yet.</p>
                )
              ) : (
                visible.map((clause, i) => (
                  <Section
                    key={clause.clause_id ?? `clause-${i}`}
                    contract={contract}
                    clause={clause}
                    number={clauses.indexOf(clause) + 1}
                    findings={findingsForClause(findings, clause.clause_id)}
                    checks={contract.metrics?.clause_checks?.[clause.clause_id ?? ""] ?? []}
                    facts={keyFacts.filter((f) => f.clause_id && f.clause_id === clause.clause_id)}
                    request={
                      contract.status === ContractStatus.CHANGES_REQUESTED
                        ? contract.review?.clause_requests?.find((r) => r.clause_id === clause.clause_id)
                        : undefined
                    }
                    flashed={!!clause.clause_id && clause.clause_id === highlightedClauseId}
                    editing={!!clause.clause_id && editingId === clause.clause_id}
                    editBlockedReason={editBlockedReason}
                    onEdit={() => setEditingId(clause.clause_id ?? null)}
                    onDoneEditing={() => setEditingId(null)}
                    onShowFindings={onShowClauseFindings}
                    onFix={onFixClause}
                  />
                ))
              )}
              {view === "document" && clauses.length > 0 && visible.length === 0 && (
                <p className="py-10 text-center text-sm text-slate-500">No clause matches "{query}".</p>
              )}
            </div>

            <SignatureCeremony contract={contract} findings={findings} />

            {/* Page footer */}
            <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4 text-[10px] text-slate-400 sm:px-12">
              <span>Derham CLM • Confidential legal document</span>
              <span className="font-mono">{reference(contract._id)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function LetterheadField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span className="text-[10px] font-semibold text-slate-500 uppercase">{label}</span>
      <div className="truncate font-semibold text-slate-900">{value}</div>
    </div>
  );
}

/** A clause's text with its key facts marked where they are (as in the formatted view). */
function markFacts(text: string, facts: KeyField[]): ReactNode {
  type Hit = { start: number; end: number; field: KeyField; i: number };
  const hits: Hit[] = [];
  facts.forEach((field, i) => {
    const words = field.excerpt.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const m = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")).exec(text);
    if (m && !hits.some((h) => m.index < h.end && h.start < m.index + m[0].length)) {
      hits.push({ start: m.index, end: m.index + m[0].length, field, i });
    }
  });
  if (!hits.length) return text;
  hits.sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let at = 0;
  for (const h of hits) {
    out.push(text.slice(at, h.start));
    out.push(
      <mark key={h.field.key} className="key-fact text-inherit" data-key-fact={h.field.key} title={h.field.label}
        data-key-fact-index={h.i}>
        {text.slice(h.start, h.end)}
      </mark>,
    )
    at = h.end;
  }
  out.push(text.slice(at));
  return out;
}

function Section({
  contract,
  clause,
  number,
  findings,
  flashed,
  editing,
  editBlockedReason,
  onEdit,
  onDoneEditing,
  onShowFindings,
  onFix,
  checks,
  facts,
  request,
}: {
  contract: ContractDocument;
  clause: Clause;
  number: number;
  findings: ComplianceFinding[];
  checks: RuleCheck[];
  facts: KeyField[];
  /** What a reviewer asked to change in this clause (FR-WF-02), while changes are requested. */
  request?: ClauseRequest;
  flashed: boolean;
  editing: boolean;
  editBlockedReason?: string;
  onEdit: () => void;
  onDoneEditing: () => void;
  onShowFindings: (clauseId: string) => void;
  onFix: (clause: Clause) => void;
}) {
  const worst = worstOf(findings);
  const WorstIcon = worst ? SEVERITY_ICON[worst] : null;
  const text = clause.text || clause.content || "";

  return (
    <div
      id={clause.clause_id ? `clause-${clause.clause_id}` : undefined}
      className={cx(
        "group scroll-mt-6 rounded-lg px-3 py-2 transition",
        clause.level === 2 && "ms-4",
        flashed ? "bg-orange-50/70 ring-2 ring-primary" : editing ? "bg-slate-50 ring-1 ring-slate-200" : "hover:bg-slate-50/70"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h4 className="font-title text-[15px] font-bold text-slate-900" dir="auto">
            {number}. {clause.heading || "Untitled clause"}
          </h4>
          {clause.type && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
              {humanize(clause.type)}
            </span>
          )}
          {worst && WorstIcon && clause.clause_id && (
            <button
              type="button"
              onClick={() => onShowFindings(clause.clause_id!)}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Show ${findings.length} finding${findings.length === 1 ? "" : "s"} for this clause`}
            >
              <Chip color={SEVERITY_CHIP[worst]} className="gap-1 hover:brightness-95">
                <WorstIcon aria-hidden className="size-3.5" />
                <span className="tabular-nums">{findings.length}</span> finding{findings.length === 1 ? "" : "s"}
              </Chip>
            </button>
          )}
        </div>

        {!editing && clause.clause_id && (
          <div className="flex items-center gap-1.5">
            {worst && !editBlockedReason && (
              <Button variant="ghost" size="sm" onClick={() => onFix(clause)}>
                <SparkleIcon aria-hidden className="size-4 text-orange-700" />
                Fix with AI
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={onEdit}
              disabled={!!editBlockedReason}
              title={editBlockedReason}
            >
              <PencilSimpleIcon aria-hidden className="size-4" />
              Edit clause
            </Button>
          </div>
        )}
      </div>

      {editing && clause.clause_id ? (
        <ClauseEditor contract={contract} clause={clause} onDone={onDoneEditing} />
      ) : (
        <>
          <p className="mt-1 text-[15px] leading-7 whitespace-pre-wrap text-slate-700" dir="auto">
            {markFacts(text, facts)}
          </p>
          {request && (
            <div role="note" className="mt-2 flex gap-2 rounded-lg border border-orange-300 bg-orange-500/10 px-3 py-2 text-sm">
              <NotePencilIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-orange-700" />
              <div className="min-w-0">
                <p className="font-semibold text-orange-700">
                  Change requested by {contract.review?.reviewer_name}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-800" dir="auto">{request.note}</p>
              </div>
            </div>
          )}
          <ClauseChecks checks={checks} />
        </>
      )}
    </div>
  );
}

function ClauseEditor({ contract, clause, onDone }: { contract: ContractDocument; clause: Clause; onDone: () => void }) {
  const queryClient = useQueryClient();
  const updateClause = useUpdateClause();
  const [heading, setHeading] = useState(clause.heading ?? "");
  const [text, setText] = useState(clause.text || clause.content || "");
  const [conflict, setConflict] = useState(false);
  const changed = text !== (clause.text || clause.content || "") || heading !== (clause.heading ?? "");

  const save = () => {
    setConflict(false);
    updateClause.mutate(
      {
        contractId: contract._id,
        clauseId: clause.clause_id!,
        data: { text, heading: heading.trim() || undefined, expected_version: contract.version },
      },
      {
        onSuccess: () => {
          toast.success("Clause saved. The compliance check will need a re-run.");
          onDone();
        },
        onError: (error) => {
          if (getVersionConflict(error)) setConflict(true);
        },
      }
    );
  };

  return (
    <div className="mt-2 flex flex-col gap-2">
      <input
        aria-label="Clause heading"
        value={heading}
        onChange={(e) => setHeading(e.target.value)}
        dir="auto"
        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 font-title text-[15px] font-bold text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
      />
      <textarea
        aria-label="Clause text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        dir="auto"
        autoFocus
        className="field-sizing-content min-h-28 w-full resize-y rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[15px] leading-7 text-slate-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
      />
      {conflict && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700">
          Someone saved a newer version of this contract. Reload it, then edit again.
          <Button
            variant="outline"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: contractKeys.detail(contract._id) })}
          >
            Reload
          </Button>
        </div>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone} disabled={updateClause.isPending}>
          Cancel
        </Button>
        <Button size="sm" onClick={save} disabled={!changed || !text.trim() || updateClause.isPending}>
          {updateClause.isPending ? "Saving…" : "Save clause"}
        </Button>
      </div>
    </div>
  );
}

function SignatureCeremony({ contract, findings }: { contract: ContractDocument; findings: ComplianceFinding[] }) {
  const signature = contract.signature;
  const checked = contract.compliance_score != null;
  const serious = findings.filter((f) => {
    const s = f.severity.toLowerCase();
    return s === Severity.CRITICAL || s === Severity.HIGH;
  }).length;

  return (
    <div className="border-t border-slate-200 bg-white p-4 sm:px-12 sm:py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SignatureIcon aria-hidden className="size-4 text-orange-700" />
          <h4 className="font-title text-sm font-bold text-slate-900">Electronic signature & compliance seal</h4>
        </div>
        {!checked ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
            <FileTextIcon aria-hidden className="size-3.5" />
            Compliance not checked yet
          </span>
        ) : serious === 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
            <ShieldCheckIcon aria-hidden className="size-3.5" />
            Compliance checked · score {Math.round(contract.compliance_score!)}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
            <ShieldWarningIcon aria-hidden className="size-3.5" />
            {serious} critical or high finding{serious === 1 ? "" : "s"} open
          </span>
        )}
      </div>

      {signature ? (
        <div className="mt-3 flex flex-col justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center">
          <div>
            <div className="text-xs font-semibold text-emerald-900">Electronically signed & sealed</div>
            <div className="mt-1 font-serif text-2xl text-slate-900 italic">{signature.signer_name}</div>
            <div className="mt-1 text-[11px] text-emerald-800">
              {format(new Date(signature.signed_at), "d MMM yyyy 'at' HH:mm")} •{" "}
              {formatDistanceToNowStrict(new Date(signature.signed_at), { addSuffix: true })}
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">
            <CheckCircleIcon aria-hidden className="size-4" />
            Signed
          </span>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
          {contract.status === ContractStatus.APPROVED ? (
            <p className="flex items-center gap-2">
              <SealCheckIcon aria-hidden className="size-4 text-emerald-700" />
              This contract is approved and ready to sign. Use <strong>Sign</strong> at the top of the page.
            </p>
          ) : (
            <p>
              Signing opens once the contract is <strong>approved</strong>. Current status:{" "}
              {getStatusLabel(contract.status).toLowerCase()}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
