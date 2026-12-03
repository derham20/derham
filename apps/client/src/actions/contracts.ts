import { jobsActions, runMockJob, type JobUpdate } from "./jobs";
import {
  findContract,
  mock,
  mockContracts,
  mockError,
  mockUser,
  newId,
  now,
  pending,
  removeWhere,
  SAMPLE_CONTENT,
} from "./mock-data";

function createMockContract(name: string, content: string, category?: string): Promise<ContractDocument> {
  const contract: ContractDocument = {
    _id: newId("ct"),
    file_name: name,
    file_id: newId("file"),
    created_by: mockUser.id,
    category,
    content,
    status: ContractStatus.DRAFT,
    created_at: now(),
    uploaded_at: now(),
    last_updated: now(),
    version: 1,
    clauses: [],
    findings: [],
    risks: [],
    extraction: pending(),
    compliance: pending(),
    active_job: null,
    signature: null,
  };
  mockContracts.unshift(contract);
  return mock(contract);
}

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
  author_id: string;
  diff_summary: DiffSummary;
  changed_fields: string[];
  created_at: string;
}

export const contractActions = {
  async listContracts(
    params?: ContractsListParams
  ): Promise<ContractDocument[]> {
    const key = (params?.sort_by ?? "created_at") as keyof ContractDocument;
    const dir = params?.sort_order === "asc" ? 1 : -1;
    const skip = params?.skip ?? 0;
    const list = mockContracts
      .filter((c) => !params?.status || c.status === params.status)
      .sort((a, b) => String(a[key] ?? "").localeCompare(String(b[key] ?? "")) * dir)
      .slice(skip, skip + (params?.limit ?? 1000));
    return mock(list);
  },

  async getContract(id: string): Promise<ContractDocument> {
    return mock(findContract(id));
  },

  async getTreatmentStatus(id: string): Promise<TreatmentStatus> {
    const c = findContract(id);
    const treated = c.extraction.status === "done" && c.compliance.status === "done";
    return mock({
      extraction: c.extraction,
      compliance: c.compliance,
      treated,
      next_action: c.extraction.status !== "done" ? "extract_clauses" : treated ? null : "compliance_check",
      active_job: null,
    });
  },

  async getVersions(
    id: string,
    skip = 0,
    limit = 50
  ): Promise<ContractVersionEntry[]> {
    const c = findContract(id);
    const versions = Array.from({ length: c.version }, (_, i) => ({
      id: `${id}-v${c.version - i}`,
      version: c.version - i,
      content_hash: `mock-${c.version - i}`,
      author_id: c.created_by ?? mockUser.id,
      diff_summary: { lines_added: 0, lines_removed: 0, changed: i < c.version - 1 },
      changed_fields: [],
      created_at: c.last_updated,
    }));
    return mock(versions.slice(skip, skip + limit));
  },

  async uploadContract(
    formData: FormData,
    name?: string,
    category?: string
  ): Promise<ContractDocument> {
    // shortcut: the uploaded file isn't read (no OCR without a backend), the sample text stands in for it.
    const file = formData.get("file");
    const fileName = name || (file instanceof File ? file.name : "Uploaded contract");
    return createMockContract(fileName, SAMPLE_CONTENT, category);
  },

  async uploadContractContent(
    content: string,
    fileName: string,
    category?: string
  ): Promise<ContractDocument> {
    return createMockContract(fileName, content, category);
  },

  async updateContractStatus(
    id: string,
    status: ContractStatus,
    _expected_version?: number,
    signature_image?: string
  ): Promise<ContractDocument> {
    const c = findContract(id);
    c.status = status;
    c.version += 1;
    c.last_updated = now();
    if (signature_image) {
      c.signature = {
        image_key: signature_image,
        signer_id: mockUser.id,
        signer_name: mockUser.full_name,
        signed_at: now(),
      };
    }
    return mock(c);
  },

  async exportPdf(_id: string): Promise<Blob> {
    throw mockError("PDF export isn't available in the mock frontend");
  },

  async updateContract(
    id: string,
    data: {
      content?: string;
      name?: string;
      category?: string;
      expected_version?: number;
    }
  ): Promise<ContractDocument> {
    const c = findContract(id);
    if (data.content !== undefined) c.content = data.content;
    if (data.name !== undefined) c.file_name = data.name;
    if (data.category !== undefined) c.category = data.category;
    c.version += 1;
    c.last_updated = now();
    runMockJob(`/contract/${id}/extract-clauses`);
    runMockJob(`/contract/${id}/compliance-check`);
    return mock(c);
  },

  async regenerateClause(
    contractId: string,
    clauseId: string
  ): Promise<ClauseRegenerationResult> {
    const c = findContract(contractId);
    const clause = c.clauses?.find((x) => x.clause_id === clauseId);
    if (!clause) throw mockError("Clause not found", 404);
    const findings = findingsForClause(c.findings, clauseId);
    return mock(
      {
        text: `${clause.text ?? clause.content ?? ""}\n\n(Mock rewrite: no AI is connected.)`,
        rationale: "Mock rewrite generated locally.",
        addressed_finding_ids: findings.map((f) => f.finding_id),
      },
      800
    );
  },

  async updateClause(
    contractId: string,
    clauseId: string,
    data: { text: string; heading?: string; expected_version?: number }
  ): Promise<ContractDocument> {
    const c = findContract(contractId);
    const clause = c.clauses?.find((x) => x.clause_id === clauseId);
    if (!clause) throw mockError("Clause not found", 404);
    clause.text = data.text;
    if (data.heading !== undefined) clause.heading = data.heading;
    c.compliance = { ...c.compliance, status: "stale", updated_at: now() };
    c.version += 1;
    return mock(c);
  },

  async deleteContract(id: string): Promise<{ message: string }> {
    removeWhere(mockContracts, (c) => c._id === id);
    return mock({ message: "Contract deleted" });
  },

  async startExtraction(id: string): Promise<{ job_id: string }> {
    runMockJob(`/contract/${id}/extract-clauses`);
    return mock({ job_id: newId("job") });
  },

  async startComplianceCheck(id: string, _policyIds?: string[]): Promise<{ job_id: string }> {
    runMockJob(`/contract/${id}/compliance-check`);
    return mock({ job_id: newId("job") });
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
    _policyIds?: string[]
  ): Promise<{
    status: string;
    compliance_score: number;
    findings: ComplianceFinding[];
    metrics: ComplianceMetrics;
    executive_summary: string;
    recommendation: string;
    required_actions: string[];
  }> {
    return jobsActions.runJob(`/contract/${id}/compliance-check`, onUpdate);
  },

  async retryProcessing(id: string): Promise<{ job_id: string }> {
    const c = findContract(id);
    runMockJob(`/contract/${id}/${c.extraction.status === "done" ? "compliance-check" : "extract-clauses"}`);
    if (c.status === ContractStatus.PROCESSING_FAILED) c.status = ContractStatus.DRAFT;
    return mock({ job_id: newId("job") });
  },

  // Get dashboard statistics
  async getDashboardStats(): Promise<DashboardStats> {
    const contracts = await this.listContracts({ limit: 1000 });

    const totalContracts = contracts.length;
    const pendingContracts = contracts.filter(
      (c) =>
        c.status === ContractStatus.UNDER_REVIEW ||
        c.status === ContractStatus.DRAFT
    ).length;
    const completedContracts = contracts.filter(
      (c) =>
        c.status === ContractStatus.APPROVED ||
        c.status === ContractStatus.SIGNED
    ).length;
    const discardedContracts = contracts.filter(
      (c) => c.status === ContractStatus.REJECTED
    ).length;
    // FR-PIPE-08: derived from the real per-stage state, not a null check
    // (kept inline — lib/contract-status.ts's isTreated already imports
    // ContractDocument from this file, so importing back would cycle).
    const untreatedContracts = contracts.filter(
      (c) => !(c.extraction?.status === "done" && c.compliance?.status === "done")
    ).length;

    return {
      totalContracts,
      pendingContracts,
      completedContracts,
      discardedContracts,
      untreatedContracts,
    };
  },
};
