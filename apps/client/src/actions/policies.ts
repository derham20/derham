import { findPolicy, mock, mockPolicies, mockUser, newId, now, removeWhere } from "./mock-data";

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
  async listPolicies(params?: PoliciesListParams): Promise<Policy[]> {
    const q = params?.q?.toLowerCase();
    return mock(
      mockPolicies.filter(
        (p) =>
          p.status !== PolicyStatus.DELETED &&
          (!params?.country || p.country === params.country) &&
          (!params?.policy_type || p.policy_type === params.policy_type) &&
          (!params?.status || p.status === params.status) &&
          (!params?.created_by || p.created_by === params.created_by) &&
          (!q || p.name.toLowerCase().includes(q))
      )
    );
  },

  async getFacets(): Promise<PolicyFacets> {
    return mock({
      countries: [...new Set(mockPolicies.map((p) => p.country))],
      policy_types: [...new Set(mockPolicies.map((p) => p.policy_type))],
    });
  },

  async importPolicy(data: PolicyImport): Promise<Policy> {
    const source = findPolicy(data.source_policy_id);
    const policy: Policy = {
      ...structuredClone(source),
      id: newId("pol"),
      name: data.custom_name,
      created_by: mockUser.id,
      created_at: now(),
      updated_at: now(),
      status: PolicyStatus.DRAFT,
      source_policy_id: source.id,
    };
    mockPolicies.push(policy);
    return mock(policy);
  },

  async getPolicy(id: string): Promise<Policy> {
    return mock(findPolicy(id));
  },

  async createPolicy(data: PolicyCreate): Promise<Policy> {
    const policy: Policy = {
      ...data,
      id: newId("pol"),
      version: 1,
      clauses: data.clauses ?? [],
      created_by: mockUser.id,
      created_at: now(),
      updated_at: now(),
      status: data.status ?? PolicyStatus.DRAFT,
    };
    mockPolicies.push(policy);
    return mock(policy);
  },

  async updatePolicy(id: string, data: PolicyUpdate): Promise<Policy> {
    const policy = findPolicy(id);
    Object.assign(policy, data, { version: policy.version + 1, updated_at: now() });
    return mock(policy);
  },

  async deletePolicy(id: string): Promise<{ detail: string }> {
    removeWhere(mockPolicies, (p) => p.id === id);
    return mock({ detail: "deleted" });
  },

  async bulkCreatePolicies(
    policies: DiscoveredPolicy[]
  ): Promise<BulkCreateResult> {
    const created = policies.map((d) => {
      const policy: Policy = {
        id: newId("pol"),
        name: d.name,
        description: d.description,
        country: d.country,
        policy_type: d.policy_type,
        version: 1,
        clauses: d.clauses.map((c) => ({ ...c, clause_id: newId("pc"), mandatory: false })),
        created_by: mockUser.id,
        created_at: now(),
        updated_at: now(),
        status: PolicyStatus.DRAFT,
      };
      mockPolicies.push(policy);
      return policy;
    });
    return mock({ created, skipped: [] });
  },
};
