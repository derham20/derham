// In-memory mock store: the frontend runs with no backend. Every action in
// src/actions reads/writes here, so mutations persist until a page reload.
// Type-only imports: contracts.ts/policies.ts import this module, so runtime
// enum imports would hit a circular-init TDZ. Enum values are cast literals.
import type {
  AnalysisSource,
  ComplianceDomain,
  ContractStatus,
  FindingType,
  ImpactLevel,
  Severity,
  ComplianceFinding,
  ComplianceMetrics,
  ContractDocument,
  StageState,
} from "./contracts";
import type { Policy, PolicyStatus } from "./policies";
import type { User } from "./auth";
import type { Member, Organization, PendingInvite } from "./organizations";
import type { Comment } from "./comments";
import type { Approval } from "./approvals";
import type { ActivityEntry } from "./activity";
import type { NotificationEntry, NotificationPreferences } from "./notifications";
import type { Integration, SyncLogEntry } from "./integrations";
import type { OrgSettings, UserSettings } from "./settings";

/** Resolve with a copy after a short delay, like a network round-trip. */
export function mock<T>(value: T, ms = 250): Promise<T> {
  return new Promise((resolve) =>
    setTimeout(() => resolve(structuredClone(value)), ms)
  );
}

export function mockError(message: string, code = 400): Error {
  return new Error(JSON.stringify({ error: { message, code } }));
}

let seq = 1000;
export const newId = (prefix: string) => `${prefix}-${++seq}`;
export const now = () => new Date().toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

export const done = (d = 0): StageState => ({ status: "done", error: null, updated_at: daysAgo(d) });
export const pending = (): StageState => ({ status: "pending", error: null, updated_at: now() });

export const mockUser: User = {
  id: "user-1",
  email: "demo@derham.app",
  full_name: "Demo User",
  created_at: daysAgo(90),
};

export const mockOrg: Organization = { id: "org-1", name: "Derham Demo", role: "admin" };

export const mockMembers: Member[] = [
  { user_id: "user-1", role: "admin", email: mockUser.email, full_name: mockUser.full_name },
  { user_id: "user-2", role: "editor", email: "sara@derham.app", full_name: "Sara Haddad" },
  { user_id: "user-3", role: "viewer", email: "omar@derham.app", full_name: "Omar Benali" },
];

export const mockInvites: PendingInvite[] = [
  { id: "inv-1", email: "legal@partner.com", role: "editor", invited_by: "user-1" },
];

export const mockFindings: ComplianceFinding[] = [
  {
    finding_id: "f-1",
    finding_type: "weak_provision" as FindingType,
    domain: "payment_terms" as ComplianceDomain,
    severity: "high" as Severity,
    impact: "significant" as ImpactLevel,
    confidence_score: 0.86,
    title: "Payment term exceeds policy limit",
    description: "Payment is due within 90 days; the procurement policy caps it at 60 days.",
    affected_clauses: [{ clause_id: "c-2", heading: "Payment Terms" }],
    policy_violations: [{ policy_name: "Procurement Policy", requirement: "Net 60 maximum" }],
    remediation_actions: [{ action_type: "edit", description: "Reduce the payment term to 60 days.", priority: 1 }],
    source: "compliance_agent" as AnalysisSource,
  },
  {
    finding_id: "f-2",
    finding_type: "missing_clause" as FindingType,
    domain: "data_privacy" as ComplianceDomain,
    severity: "medium" as Severity,
    impact: "moderate" as ImpactLevel,
    confidence_score: 0.74,
    title: "No data-protection clause",
    description: "The contract handles customer data but has no data-protection obligations.",
    affected_clauses: [],
    policy_violations: [],
    remediation_actions: [{ action_type: "add", description: "Add a GDPR-style data-protection clause.", priority: 2 }],
    source: "compliance_agent" as AnalysisSource,
  },
];

export const mockMetrics: ComplianceMetrics = {
  overall_score: 72,
  completeness_score: 80,
  total_findings: 2,
  critical_count: 0,
  high_count: 1,
  medium_count: 1,
  low_count: 0,
  domains_analyzed: ["payment_terms" as ComplianceDomain, "data_privacy" as ComplianceDomain],
  missing_critical_clauses: ["Data protection"],
};

export const SAMPLE_CONTENT = `# Service Agreement

## 1. Scope
The Provider shall deliver the software maintenance services described in Annex A.

## 2. Payment Terms
The Client shall pay each invoice within ninety (90) days of receipt.

## 3. Termination
Either party may terminate this Agreement with thirty (30) days' written notice.`;

export const mockClausesFor = (content: string) =>
  content
    .split(/\n(?=## )/)
    .filter((block) => block.startsWith("## "))
    .map((block, i) => {
      const [heading, ...rest] = block.split("\n");
      return {
        clause_id: `c-${i + 1}`,
        heading: heading.replace(/^##\s*/, ""),
        text: rest.join("\n").trim(),
        level: 2,
        type: "clause",
        confidence: 0.9,
      };
    });

function contract(
  id: string,
  name: string,
  status: ContractStatus,
  age: number,
  treated: boolean,
  content = SAMPLE_CONTENT
): ContractDocument {
  return {
    _id: id,
    file_name: name,
    file_id: `file-${id}`,
    created_by: "user-1",
    category: "Services",
    content,
    status,
    created_at: daysAgo(age),
    uploaded_at: daysAgo(age),
    last_updated: daysAgo(age),
    version: 1,
    clauses: treated ? mockClausesFor(content) : [],
    findings: treated ? mockFindings : [],
    risks: treated ? mockFindings : [],
    metrics: treated ? mockMetrics : undefined,
    compliance_score: treated ? mockMetrics.overall_score : undefined,
    executive_summary: treated ? "Mostly compliant; payment terms and data protection need attention." : undefined,
    recommendation: treated ? "Revise before approval." : undefined,
    extraction: treated ? done(age) : pending(),
    compliance: treated ? done(age) : pending(),
    active_job: null,
    signature: null,
  };
}

export const mockContracts: ContractDocument[] = [
  contract("ct-1", "Maintenance Service Agreement", "under_review" as ContractStatus, 2, true),
  contract("ct-2", "Office Lease 2026", "approved" as ContractStatus, 12, true),
  contract("ct-3", "NDA - Acme Corp", "draft" as ContractStatus, 1, false),
  contract("ct-4", "Consulting Contract", "rejected" as ContractStatus, 30, true),
];

export const mockPolicies: Policy[] = [
  {
    id: "pol-1",
    name: "Procurement Policy",
    country: "Morocco",
    policy_type: "Procurement",
    description: "Payment and supplier rules for purchases.",
    version: 1,
    clauses: [
      { clause_id: "pc-1", title: "Payment term", text: "Payment terms must not exceed 60 days.", numeric_limits: { max_days: 60 }, mandatory: true },
      { clause_id: "pc-2", title: "Termination", text: "Contracts must allow termination with 30 days' notice.", mandatory: false },
    ],
    created_by: "user-1",
    created_at: daysAgo(40),
    updated_at: daysAgo(10),
    status: "active" as PolicyStatus,
  },
  {
    id: "pol-2",
    name: "Data Protection Policy",
    country: "France",
    policy_type: "Privacy",
    description: "Personal-data handling obligations.",
    version: 2,
    clauses: [
      { clause_id: "pc-3", title: "Data protection", text: "Contracts handling personal data must include GDPR obligations.", mandatory: true },
    ],
    created_by: "user-2",
    created_at: daysAgo(60),
    updated_at: daysAgo(5),
    status: "draft" as PolicyStatus,
  },
];

export const mockComments: Comment[] = [
  { id: "cm-1", contract_id: "ct-1", author_id: "user-2", text: "Can we push payment terms to 60 days?", clause_id: "c-2", resolved: false, created_at: daysAgo(1) },
];

export const mockApprovals: Record<string, Approval> = {
  "ct-1": { id: "ap-1", contract_id: "ct-1", reviewer_id: "user-1", assigned_by: "user-2", status: "pending", comment: null, created_at: daysAgo(1), decided_at: null },
};

export const mockActivity: ActivityEntry[] = [
  { id: "a-1", actor_id: "user-1", action_type: "contract.uploaded", target_type: "contract", target_id: "ct-1", metadata: { name: "Maintenance Service Agreement" }, created_at: daysAgo(2) },
  { id: "a-2", actor_id: "user-2", action_type: "comment.created", target_type: "contract", target_id: "ct-1", metadata: {}, created_at: daysAgo(1) },
  { id: "a-3", actor_id: "user-1", action_type: "contract.status_changed", target_type: "contract", target_id: "ct-2", metadata: { new_status: "approved" }, created_at: daysAgo(12) },
];

export const mockNotifications: NotificationEntry[] = [
  { id: "n-1", type: "approval_request", body: "Sara asked you to review Maintenance Service Agreement.", link: "/contracts/ct-1", read: false, created_at: daysAgo(1) },
  { id: "n-2", type: "comment", body: "New comment on Maintenance Service Agreement.", link: "/contracts/ct-1", read: true, created_at: daysAgo(1) },
];

export const mockNotificationPrefs: NotificationPreferences = {
  contract_updates: true,
  policy_changes: true,
  approval_requests: true,
  weekly_summary: false,
};

export const mockIntegrations: Integration[] = [
  { provider: "webhook", status: "disconnected", config: {}, last_synced_at: null, error: null },
  { provider: "hubspot", status: "disconnected", config: {}, last_synced_at: null, error: null },
];

export const mockSyncLogs: SyncLogEntry[] = [];

export const mockUserSettings: UserSettings = { language: "en", timezone: "UTC" };
export const mockOrgSettings: OrgSettings = { default_policy_id: null, approval_workflow: "single", retention_days: 365 };

export function findContract(id: string): ContractDocument {
  const c = mockContracts.find((x) => x._id === id);
  if (!c) throw mockError("Contract not found", 404);
  return c;
}

export function findPolicy(id: string): Policy {
  const p = mockPolicies.find((x) => x.id === id);
  if (!p) throw mockError("Policy not found", 404);
  return p;
}

export function removeWhere<T>(list: T[], match: (item: T) => boolean): void {
  const i = list.findIndex(match);
  if (i !== -1) list.splice(i, 1);
}
