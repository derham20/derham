import type { RichDoc } from "@/components/editor/rich-extensions";
import { api, query } from "./api";
import { jobsActions, type JobUpdate } from "./jobs";

export enum ContractStatus {
  DRAFT = "draft",
  UNDER_REVIEW = "under_review",
  /** A reviewer asked for changes in some clauses: the author changes them and sends it back (FR-WF-02). */
  CHANGES_REQUESTED = "changes_requested",
  APPROVED = "approved",
  REJECTED = "rejected",
  SIGNED = "signed",
  // Extraction or compliance-check crashed on its own (bad OCR, empty
  // content, agent error) — the pipeline stopped, nobody rejected it.
  PROCESSING_FAILED = "processing_failed",
}

export interface Clause {
  clause_id?: string;
  text?: string;
  content?: string;
  heading?: string;
  level?: number;
  type?: string;
  confidence?: number;
}

// Compliance Schema Types
export enum FindingType {
  POLICY_VIOLATION = "policy_violation",
  MISSING_CLAUSE = "missing_clause",
  WEAK_PROVISION = "weak_provision",
  LEGAL_RISK = "legal_risk",
  FINANCIAL_RISK = "financial_risk",
  RED_FLAG = "red_flag",
}

export enum ComplianceDomain {
  POLICY_COMPLIANCE = "policy_compliance",
  FINANCIAL = "financial",
  LEGAL = "legal",
  DATA_PRIVACY = "data_privacy",
  PAYMENT_TERMS = "payment_terms",
  DISPUTE_RESOLUTION = "dispute_resolution",
  INDEMNIFICATION = "indemnification",
  CONFIDENTIALITY = "confidentiality",
}

export enum Severity {
  CRITICAL = "critical",
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
  INFO = "info",
}

export enum ImpactLevel {
  SEVERE = "severe",
  SIGNIFICANT = "significant",
  MODERATE = "moderate",
  MINIMAL = "minimal",
}

export enum AnalysisSource {
  COMPLIANCE_AGENT = "compliance_agent",
  TARIFF_AGENT = "tariff_agent",
  EXTERNAL_REVIEW_AGENT = "external_review_agent",
  ORCHESTRATOR = "orchestrator",
}

export interface PolicyReference {
  policy_name: string;
  requirement: string;
  section?: string;
}

export interface AffectedClause {
  clause_id: string;
  heading?: string;
  excerpt?: string;
}

export interface RemediationAction {
  action_type: string;
  description: string;
  priority: number;
}

export interface ComplianceFinding {
  finding_id: string;
  finding_type: FindingType;
  domain: ComplianceDomain;
  severity: Severity;
  impact: ImpactLevel;
  confidence_score: number;
  title: string;
  description: string;
  affected_clauses: AffectedClause[];
  policy_violations: PolicyReference[];
  remediation_actions: RemediationAction[];
  business_consequence?: string;
  source: AnalysisSource;
}

// FR-AI-07: a proposed clause rewrite, returned by /clauses/{id}/regenerate
// and never saved until the user confirms via updateClause.
export interface ClauseRegenerationResult {
  text: string;
  rationale: string;
  addressed_finding_ids: string[];
}

export interface ComplianceMetrics {
  overall_score: number;
  completeness_score: number;
  total_findings: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  domains_analyzed: ComplianceDomain[];
  missing_critical_clauses: string[];
  /** How many rules applied and were checked. */
  rules_checked?: number;
  /** Every rule each clause was checked against, and how it went (clause_id -> checks). */
  clause_checks?: Record<string, RuleCheck[]>;
  /** The rules about the document as a whole (what it must contain…). */
  document_checks?: (RuleCheck & { clause_ids: string[] })[];
}

/** A clause checked against one rule: whether it complies, why, and the law behind the rule. */
export interface RuleCheck {
  rule_key: string;
  title: string;
  policy_name: string;
  status: "compliant" | "partial" | "non_compliant" | "missing";
  reason: string;
  severity: "blocking" | "major" | "minor" | "info";
  legal_basis: { citation: string; source_url?: string }[];
}

/** A key fact of the document, for its type (salary, rent, term…), and where it was read. */
export interface KeyField {
  key: string;
  label: string;
  value: string;
  excerpt: string;
  clause_id: string;
  /** Where the excerpt is in the contract's text (character offsets); null when it couldn't be placed. */
  start: number | null;
  end: number | null;
  /** The AI found this kind of fact itself (it wasn't in the knowledge base for this type before). */
  found: boolean;
}

/** What the analysis read about the document as a whole: the context each clause is checked in. */
export interface DocumentProfile {
  parties: { name: string; role: string; kinds: string[]; country: string; foreign: boolean }[];
  international: boolean;
  governing_law: string;
  jurisdiction: string;
  currencies: string[];
  place_of_performance: string;
  summary: string;
  key_fields: KeyField[];
}

/** The kinds of document the analysis tells apart (DocumentType on the server). */
export const DOCUMENT_TYPES: Record<string, string> = {
  employment_contract: "Employment contract", service_agreement: "Service agreement",
  sale_or_supply: "Sale / supply contract", distribution_or_franchise: "Distribution / franchise", lease: "Lease",
  real_estate_sale: "Real estate sale", loan_or_credit: "Loan / credit", guarantee: "Guarantee",
  insurance: "Insurance contract", nda: "Non-disclosure agreement",
  partnership_or_shareholders: "Partnership / shareholders' agreement", public_procurement: "Public procurement",
  ecommerce_terms: "E-commerce terms", consumer_contract: "Consumer contract", power_of_attorney: "Power of attorney",
  purchase_order: "Purchase order", invoice: "Invoice", quote: "Quote", other: "Other",
};

// FR-PIPE-06: per-stage pipeline state, kept separate from the contract's
// business `status` — a stage can be `stale` after an edit even when the
// business status hasn't changed.
export type StageStatusValue = "pending" | "running" | "done" | "failed" | "stale";

export interface StageState {
  status: StageStatusValue;
  error: string | null;
  updated_at: string;
  policy_ids?: string[] | null;
}

// FR-SIGN-01: only present once the contract is `signed`; immutable once set.
export interface ContractSignature {
  image_key: string;
  signer_id: string;
  signer_name: string;
  signed_at: string;
}

/** Someone an owner gave access to a contract (FR-ACC-01). Owners and the uploader always have it. */
export interface Assignee {
  id: string;
  full_name: string;
  email: string;
  assigned_at: string;
}

/** FR-WF-02: the original and the version under review side by side, each change credited to its author. */
export interface ContractChanges {
  base_version: number | null;
  final_version: number | null;
  rows: ChangeRow[];
  /** Everyone credited with a change, in order of appearance. name null: no longer in the organisation. */
  authors: { id: string; name: string | null }[];
}

export interface ChangeRow {
  kind: "same" | "added" | "removed" | "changed";
  /** A line of the original; removed_by/removed_in when it is gone. */
  left: { text: string; removed_by: string[]; removed_in: number | null } | null;
  /** A line of the version under review; added_by/added_in when someone wrote it. */
  right: { text: string; added_by: string[]; added_in: number | null } | null;
}

/** The last review decision (FR-WF-02): an owner or a legal reviewer approved or rejected the contract. */
export interface ContractReview {
  reviewer_id: string;
  reviewer_name: string;
  reviewer_role: "owner" | "legal";
  decision: "approved" | "rejected" | "changes_requested";
  /** Why: required on a rejection (what to change), optional otherwise. */
  note: string | null;
  decided_at: string;
  /** On changes_requested: the clauses to change, each with what to change. */
  clause_requests?: ClauseRequest[];
}

/** A change a reviewer asked for in one clause. */
export interface ClauseRequest {
  clause_id: string;
  heading: string;
  note: string;
}

export interface ContractDocument {
  _id: string;
  file_name: string;
  /** Who else may open it (FR-ACC-01): members only see what they uploaded or were assigned. */
  assignees?: Assignee[];
  file_id: string;
  created_by?: string;
  category?: string;
  /** What kind of document it is (employment_contract, lease…): decides which rules apply. */
  document_type?: string | null;
  /** A person chose the type: re-analysis keeps it. */
  document_type_locked?: boolean;
  /** What the analysis read about the document as a whole, with its key facts. */
  profile?: DocumentProfile | null;
  signature?: ContractSignature | null;
  review?: ContractReview | null;
  content?: string;
  /** The formatted document (fonts, colours, layout): what the editor shows and edits. `content` is its text. */
  content_doc?: RichDoc;
  status: ContractStatus;
  created_at: string;
  uploaded_at: string;
  version: number;
  last_updated: string;
  clauses?: Clause[];
  risks?: ComplianceFinding[];
  compliance_score?: number;
  findings?: ComplianceFinding[];
  metrics?: ComplianceMetrics;
  executive_summary?: string;
  recommendation?: string;
  extraction: StageState;
  compliance: StageState;
  // Present only while clause extraction or the compliance check is still
  // running for this contract — the detail page renders a live processing
  // screen off this instead of details that don't fully exist yet.
  active_job?: {
    job_id: string;
    job_type: "extract_clauses" | "compliance_check";
    status: "pending" | "running" | "completed" | "failed";
    progress: number;
    stage_message: string | null;
    result: unknown;
    error: string | null;
  } | null;
}

// FR-PIPE-06: the one consolidated treatment state — the UI reads this
// instead of inferring "treated" from null clauses/risks.
export type TreatmentAction =
  | "extract_clauses"
  | "compliance_check"
  | "retry_extraction"
  | "retry_compliance"
  | null;

export interface TreatmentStatus {
  extraction: StageState;
  compliance: StageState;
  treated: boolean;
  next_action: TreatmentAction;
  active_job: ContractDocument["active_job"];
}

// FR-AI-08: the Copilot and clause list must only show findings the
// backend actually produced for this clause — never an invented score.
export function findingsForClause(
  findings: ComplianceFinding[] | undefined,
  clauseId: string | undefined
): ComplianceFinding[] {
  if (!findings || !clauseId) return [];
  return findings.filter((f) =>
    f.affected_clauses.some((a) => a.clause_id === clauseId)
  );
}

export interface ContractsListParams {
  status?: ContractStatus;
  skip?: number;
  limit?: number;
  sort_by?: string;
  sort_order?: "asc" | "desc";
}

export interface DashboardStats {
  totalContracts: number;
  pendingContracts: number;
  completedContracts: number;
  discardedContracts: number;
  untreatedContracts: number;
  // Contracts the current user created (profile page).
  myContracts: number;
}

export interface DiffSummary {
  lines_added: number;
  lines_removed: number;
  changed: boolean;
}

// FR-AUD-02 (#47): one real, backend-computed entry per save — content
// hash, real author, real diff. Never generate this shape client-side.
export interface ContractVersionEntry {
  id: string;
  version: number;
  content_hash: string;
  /** null once the account is deleted. */
  author_id: string | null;
  /** Who edited this version with the author, live in the same section (FR-COL-02). */
  co_author_ids: string[];
  diff_summary: DiffSummary;
  changed_fields: string[];
  /** The sections a live change touched. */
  sections: string[];
  /** Its text is kept: it can be opened (getVersion). False for versions saved before versions kept their text. */
  kept: boolean;
  created_at: string;
}

/** One version as it was, to read it again. */
export interface ContractVersionDetail {
  version: number;
  author_id: string | null;
  co_author_ids: string[];
  sections: string[];
  diff_summary: DiffSummary;
  changed_fields: string[];
  created_at: string;
  content: string;
  content_doc: RichDoc;
}

export const contractActions = {
  async listContracts(
    params?: ContractsListParams
  ): Promise<ContractDocument[]> {
    return api.get<ContractDocument[]>(`/contracts${query(params)}`);
  },

  async getContract(id: string): Promise<ContractDocument> {
    return api.get<ContractDocument>(`/contract/${id}`);
  },

  /** Owners only: who else may open the contract. The list replaces the current one; newly added people are notified. */
  async setAssignees(id: string, userIds: string[]): Promise<Assignee[]> {
    return api.put<Assignee[]>(`/contract/${id}/assignees`, { user_ids: userIds });
  },

  // The uploaded original (PDF, image, DOCX, text), as stored. Contracts
  // written in the app have none. Backend endpoint requested in an issue.
  /** Sets what kind of document it is; it is then analysed again with that kind's rules and key facts. */
  async setDocumentType(id: string, documentType: string): Promise<ContractDocument> {
    return api.put<ContractDocument>(`/contract/${id}/document-type`, { document_type: documentType });
  },

  async getChanges(id: string): Promise<ContractChanges> {
    return api.get<ContractChanges>(`/contract/${id}/changes`);
  },

  async getVersion(id: string, version: number): Promise<ContractVersionDetail> {
    return api.get<ContractVersionDetail>(`/contract/${id}/versions/${version}`);
  },

  /** Saves what's been typed live right away instead of on the next pause (each edit credited to its author). */
  async saveLiveEdits(id: string): Promise<{ version: number }> {
    return api.post<{ version: number }>(`/contracts/${id}/collab/save`);
  },

  /** Stores a picture added in the editor; returns the `src` the document shows it by ("images/<name>"). */
  async uploadImage(id: string, file: File): Promise<{ src: string }> {
    const form = new FormData();
    form.set("file", file);
    return api.post<{ src: string }>(`/contract/${id}/images`, form);
  },

  /** The contract as it is now, as a PDF: the upload with every saved edit in it. */
  async getLatestFile(id: string): Promise<Blob> {
    return api.blob(`/contract/${id}/file/latest`);
  },

  async getOriginalFile(id: string): Promise<Blob> {
    return api.blob(`/contract/${id}/file`);
  },

  async getTreatmentStatus(id: string): Promise<TreatmentStatus> {
    return api.get<TreatmentStatus>(`/contract/${id}/treatment-status`);
  },

  async getVersions(id: string, skip = 0, limit = 50): Promise<ContractVersionEntry[]> {
    return api.get<ContractVersionEntry[]>(`/contract/${id}/versions${query({ skip, limit })}`);
  },

  async uploadContract(
    formData: FormData,
    name?: string,
    category?: string
  ): Promise<ContractDocument> {
    if (name) formData.set("name", name);
    if (category) formData.set("category", category);
    return api.post<ContractDocument>("/contract/upload", formData);
  },

  async uploadContractContent(
    content: string,
    fileName: string,
    category?: string
  ): Promise<ContractDocument> {
    return api.post<ContractDocument>("/contract/content", { content, file_name: fileName, category });
  },

  async updateContractStatus(
    id: string,
    status: ContractStatus,
    expected_version?: number,
    signature_image?: string,
    note?: string,
    clause_requests?: { clause_id: string; note: string }[]
  ): Promise<ContractDocument> {
    return api.patch<ContractDocument>(`/contract/${id}/status`, {
      status,
      expected_version,
      signature_image,
      note,
      clause_requests,
    });
  },

  async exportPdf(id: string): Promise<Blob> {
    return api.blob(`/contract/${id}/export.pdf`);
  },

  // A content change re-runs extraction + compliance server-side; the returned
  // contract carries that job in active_job.
  async updateContract(
    id: string,
    data: {
      content?: string;
      /** The formatted document: wins over `content` (Markdown). */
      content_doc?: RichDoc;
      name?: string;
      category?: string;
      expected_version?: number;
    }
  ): Promise<ContractDocument> {
    return api.patch<ContractDocument>(`/contract/${id}`, data);
  },

  // FR-AI-07: a proposal only, nothing is saved until updateClause.
  async regenerateClause(contractId: string, clauseId: string): Promise<ClauseRegenerationResult> {
    return api.post<ClauseRegenerationResult>(`/contract/${contractId}/clauses/${clauseId}/regenerate`);
  },

  async updateClause(
    contractId: string,
    clauseId: string,
    data: { text: string; heading?: string; expected_version?: number }
  ): Promise<ContractDocument> {
    return api.patch<ContractDocument>(`/contract/${contractId}/clauses/${clauseId}`, data);
  },

  async deleteContract(id: string): Promise<{ message: string }> {
    return api.delete<{ message: string }>(`/contract/${id}`);
  },

  async startExtraction(id: string): Promise<{ job_id: string }> {
    return api.post<{ job_id: string }>(`/contract/${id}/extract-clauses`);
  },

  async startComplianceCheck(id: string, policyIds?: string[]): Promise<{ job_id: string }> {
    return api.post<{ job_id: string }>(`/contract/${id}/compliance-check`, {
      policy_ids: policyIds?.length ? policyIds : null,
    });
  },

  async extractClauses(
    id: string,
    onUpdate?: (update: JobUpdate<{ clauses: Clause[] }>) => void
  ): Promise<{ clauses: Clause[] }> {
    return jobsActions.runJob(`/contract/${id}/extract-clauses`, onUpdate);
  },

  async complianceCheck(
    id: string,
    onUpdate?: (
      update: JobUpdate<{
        status: string;
        compliance_score: number;
        findings: ComplianceFinding[];
        metrics: ComplianceMetrics;
        executive_summary: string;
        recommendation: string;
        required_actions: string[];
      }>
    ) => void,
    policyIds?: string[]
  ): Promise<{
    status: string;
    compliance_score: number;
    findings: ComplianceFinding[];
    metrics: ComplianceMetrics;
    executive_summary: string;
    recommendation: string;
    required_actions: string[];
  }> {
    return jobsActions.runJob(`/contract/${id}/compliance-check`, onUpdate, undefined, {
      policy_ids: policyIds?.length ? policyIds : null,
    });
  },

  async retryProcessing(id: string): Promise<{ job_id: string }> {
    return api.post<{ job_id: string }>(`/contract/${id}/retry`);
  },

  // Counted in SQL by the backend (FR-PIPE-08 "untreated" = not both stages done).
  async getDashboardStats(): Promise<DashboardStats> {
    return api.get<DashboardStats>("/contracts/stats");
  },
};
