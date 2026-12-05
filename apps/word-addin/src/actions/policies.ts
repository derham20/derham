import { api, query } from "./api";

export enum PolicyStatus {
  DRAFT = "draft",
  ACTIVE = "active",
  ARCHIVED = "archived",
  DELETED = "deleted",
}

export interface Policy {
  id: string;
  name: string;
  country: string;
  policy_type: string;
  description?: string;
  version: number;
  status: PolicyStatus;
  shared?: boolean;
}

export const policyActions = {
  listPolicies(params?: { status?: PolicyStatus; country?: string; q?: string }): Promise<Policy[]> {
    return api.get<Policy[]>(`/policies${query(params)}`);
  },
};
