import { api, query } from "./api";

export enum PolicyStatus {
  DRAFT = "draft",
  ACTIVE = "active",
  ARCHIVED = "archived",
  DELETED = "deleted",
}

export interface Clause {
  clause_id: string;
  title: string;
  text: string;
  numeric_limits?: Record<string, number>;
  mandatory: boolean;
}

export interface Policy {
  id: string;
  name: string;
  country: string;
  policy_type: string;
  description?: string;
  version: number;
  clauses: Clause[];
  created_by: string;
  created_at: string;
  updated_at: string;
  status: PolicyStatus;
  source_policy_id?: string | null;
  // The shared library (Algerian law seeds): read-only, import a copy to change it.
  shared?: boolean;
}

export interface PolicyCreate {
  name: string;
  country: string;
  policy_type: string;
  description?: string;
  clauses?: Clause[];
  status?: PolicyStatus;
}

export interface PolicyUpdate {
  name?: string;
  description?: string;
  clauses?: Clause[];
  status?: PolicyStatus;
}

export interface PoliciesListParams {
  country?: string;
  policy_type?: string;
  q?: string;
  status?: PolicyStatus;
  // Scopes to "my library" — omit entirely for the global discovery browse.
  created_by?: string;
}

export interface PolicyFacets {
  countries: string[];
  policy_types: string[];
}

export interface PolicyImport {
  source_policy_id: string;
  custom_name: string;
}

// A web-discovered policy, shaped as a bulk-create body plus the source it
// was drafted from — the dialog shows source_url/source_title so a
// reviewer can verify the claim before adding it (FR-POL-05).
export interface DiscoveredPolicy {
  name: string;
  description?: string;
  country: string;
  policy_type: string;
  source_url: string;
  source_title: string;
  clauses: { title: string; text: string }[];
}

export interface DiscoverPoliciesResult {
  candidates: DiscoveredPolicy[];
  sources: { url: string; title: string }[];
}

export interface BulkCreateResult {
  created: Policy[];
  skipped: string[];
}

export const policyActions = {
  // The org's own policies plus the shared library (Algerian law seeds); `created_by` narrows to "my library".
  async listPolicies(params?: PoliciesListParams): Promise<Policy[]> {
    return api.get<Policy[]>(`/policies${query(params)}`);
  },

  async getFacets(): Promise<PolicyFacets> {
    return api.get<PolicyFacets>("/policies/facets");
  },

  async importPolicy(data: PolicyImport): Promise<Policy> {
    return api.post<Policy>("/policies/import", data);
  },

  async getPolicy(id: string): Promise<Policy> {
    return api.get<Policy>(`/policies/${id}`);
  },

  async createPolicy(data: PolicyCreate): Promise<Policy> {
    return api.post<Policy>("/policies", data);
  },

  async updatePolicy(id: string, data: PolicyUpdate): Promise<Policy> {
    return api.patch<Policy>(`/policies/${id}`, data);
  },

  async deletePolicy(id: string): Promise<{ detail: string }> {
    return api.delete<{ detail: string }>(`/policies/${id}`);
  },

  async bulkCreatePolicies(policies: DiscoveredPolicy[]): Promise<BulkCreateResult> {
    return api.post<BulkCreateResult>("/policies/bulk", policies);
  },
};
