import { api, query } from "./api";
import { jobsActions, type JobUpdate } from "./jobs";

export enum ContractStatus {
  DRAFT = "draft",
  UNDER_REVIEW = "under_review",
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
}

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

export interface ContractDocument {
  _id: string;
  file_name: string;
  file_id: string;
  created_by?: string;
  category?: string;
  signature?: ContractSignature | null;
  content?: string;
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
  created_at: string;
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

  // The uploaded original (PDF, image, DOCX, text), as stored. Contracts
  // written in the app have none. Backend endpoint requested in an issue.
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
    signature_image?: string
  ): Promise<ContractDocument> {
    return api.patch<ContractDocument>(`/contract/${id}/status`, { status, expected_version, signature_image });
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
