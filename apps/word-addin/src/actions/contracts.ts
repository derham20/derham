import { api, streamSse } from "./api";

export enum ContractStatus {
  DRAFT = "draft",
  UNDER_REVIEW = "under_review",
  APPROVED = "approved",
  REJECTED = "rejected",
  SIGNED = "signed",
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

export enum FindingType {
  POLICY_VIOLATION = "policy_violation",
  MISSING_CLAUSE = "missing_clause",
  WEAK_PROVISION = "weak_provision",
  LEGAL_RISK = "legal_risk",
  FINANCIAL_RISK = "financial_risk",
  RED_FLAG = "red_flag",
}

export enum Severity {
  CRITICAL = "critical",
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
  INFO = "info",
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
  finding_type: FindingType | string;
  domain: string;
  severity: Severity | string;
  impact: string;
  confidence_score: number;
  title: string;
  description: string;
  affected_clauses: AffectedClause[];
  policy_violations: PolicyReference[];
  remediation_actions: RemediationAction[];
  business_consequence?: string;
  source: string;
}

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
  domains_analyzed: string[];
  missing_critical_clauses: string[];
}

export type StageStatusValue = "pending" | "running" | "done" | "failed" | "stale";

export interface StageState {
  status: StageStatusValue;
  error: string | null;
  updated_at: string;
  policy_ids?: string[] | null;
}

export type JobStatus = "pending" | "running" | "completed" | "failed";

export interface JobUpdate<TResult = unknown> {
  job_id: string;
  job_type?: "extract_clauses" | "compliance_check";
  status: JobStatus;
  progress: number;
  stage_message: string | null;
  result: TResult | null;
  error: string | null;
}

export interface ContractDocument {
  _id: string;
  file_name: string;
  file_id: string;
  created_by?: string;
  category?: string;
  content?: string;
  status: ContractStatus;
  created_at: string;
  uploaded_at: string;
  version: number;
  last_updated: string;
  clauses?: Clause[];
  risks?: ComplianceFinding[];
  compliance_score?: number | null;
  findings?: ComplianceFinding[];
  metrics?: ComplianceMetrics | null;
  executive_summary?: string | null;
  recommendation?: string | null;
  extraction: StageState;
  compliance: StageState;
  active_job?: JobUpdate | null;
}

const isTerminal = (u: JobUpdate) => u.status === "completed" || u.status === "failed";

export const contractActions = {
  getContract(id: string): Promise<ContractDocument> {
    return api.get<ContractDocument>(`/contract/${id}`);
  },

  createFromContent(content: string, fileName: string, category?: string): Promise<ContractDocument> {
    return api.post<ContractDocument>("/contract/content", {
      content,
      file_name: fileName,
      category: category || undefined,
    });
  },

  updateContract(
    id: string,
    data: { content?: string; name?: string; category?: string; expected_version: number }
  ): Promise<ContractDocument> {
    return api.patch<ContractDocument>(`/contract/${id}`, data);
  },

  startExtraction(id: string): Promise<{ job_id: string }> {
    return api.post<{ job_id: string }>(`/contract/${id}/extract-clauses`);
  },

  startComplianceCheck(id: string, policyIds?: string[] | null): Promise<{ job_id: string }> {
    return api.post<{ job_id: string }>(`/contract/${id}/compliance-check`, {
      policy_ids: policyIds && policyIds.length > 0 ? policyIds : null,
    });
  },

  retryProcessing(id: string): Promise<{ job_id: string }> {
    return api.post<{ job_id: string }>(`/contract/${id}/retry`);
  },

  regenerateClause(contractId: string, clauseId: string): Promise<ClauseRegenerationResult> {
    return api.post<ClauseRegenerationResult>(`/contract/${contractId}/clauses/${clauseId}/regenerate`);
  },

  async waitForJob<TResult = unknown>(
    jobId: string,
    onUpdate?: (update: JobUpdate<TResult>) => void,
    signal?: AbortSignal
  ): Promise<TResult> {
    let final: JobUpdate<TResult> | null = null;
    for await (const update of streamSse<JobUpdate<TResult>>("GET", `/jobs/${jobId}/stream`, { signal })) {
      onUpdate?.(update);
      if (isTerminal(update)) {
        final = update;
        break;
      }
    }
    if (!final) {
      throw new Error("Lost the connection to this analysis job. Retry to check its status.");
    }
    if (final.status === "failed") {
      throw new Error(final.error || "Analysis failed");
    }
    return final.result as TResult;
  },
};
