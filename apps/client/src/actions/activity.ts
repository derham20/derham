import { api, query } from "./api";
import { mock, mockActivity, now } from "./mock-data";

export interface ActivityEntry {
  id: string;
  actor_id: string;
  action_type: string;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ActivityFeedPage {
  items: ActivityEntry[];
  total: number;
}

export interface ChangePerson {
  id: string;
  full_name: string;
  email: string;
}

/** One saved change to a contract's text, like a commit: the home feed (FR-COL-02). */
export interface ContractChange {
  id: number;
  /** Edited live in the shared editor, or saved from the form. */
  kind: "edited" | "saved";
  contract_id: string;
  contract_name: string;
  version: number;
  lines_added: number;
  lines_removed: number;
  /** The sections it touched (live edits only). */
  sections: string[];
  /** null once the account is deleted. */
  author: ChangePerson | null;
  co_authors: ChangePerson[];
  created_at: string;
}

export type ActivityScope = "mine" | "team";

export interface Contributions {
  scope: ActivityScope;
  /** Days with activity only, "yyyy-MM-dd" in the viewer's time zone. */
  days: { date: string; count: number }[];
  total: number;
}

/** One thing someone did: created, edited, submitted for review, approved, signed, commented… */
export interface ActivityItem {
  id: number;
  action_type: string;
  actor: ChangePerson;
  target_type: string;
  target_id: string;
  contract_name: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export interface ContractChangesPage {
  items: ContractChange[];
  /** Pass back as `before` for the next, older page; null at the end. */
  next_before: number | null;
}

export interface VerifyResult {
  valid: boolean;
  broken_at: string | null;
  checked: number;
  guarantee: string;
}

export interface ActivityFilters {
  actor_id?: string;
  action_type?: string;
  target_type?: string;
  target_id?: string;
  // ISO date strings — sent through as "from"/"to" query params.
  from?: string;
  to?: string;
}

function matches(entry: ActivityEntry, filters?: ActivityFilters): boolean {
  if (!filters) return true;
  if (filters.actor_id && entry.actor_id !== filters.actor_id) return false;
  if (filters.action_type && entry.action_type !== filters.action_type) return false;
  if (filters.target_type && entry.target_type !== filters.target_type) return false;
  if (filters.target_id && entry.target_id !== filters.target_id) return false;
  if (filters.from && entry.created_at < filters.from) return false;
  if (filters.to && entry.created_at > filters.to) return false;
  return true;
}

export const activityActions = {
  /** Actions per day over the last year: the viewer's own, or (owners) everyone's in the organisation. */
  getContributions(scope: ActivityScope): Promise<Contributions> {
    return api.get<Contributions>(`/activity/contributions${query({ scope, tz: timeZone() })}`);
  },

  /** What was done on one day ("yyyy-MM-dd"), newest first. */
  getActivityOnDay(date: string, scope: ActivityScope): Promise<ActivityItem[]> {
    return api.get<ActivityItem[]>(`/activity/day${query({ date, scope, tz: timeZone() })}`);
  },

  getContractChanges(before?: number, limit = 15): Promise<ContractChangesPage> {
    return api.get<ContractChangesPage>(`/activity/changes${query({ before, limit })}`);
  },

  getFeed(
    skip = 0,
    limit = 50,
    filters?: ActivityFilters
  ): Promise<ActivityFeedPage> {
    const items = mockActivity.filter((e) => matches(e, filters));
    return mock({ items: items.slice(skip, skip + limit), total: items.length });
  },

  verifyChain(): Promise<VerifyResult> {
    return mock({
      valid: true,
      broken_at: null,
      checked: mockActivity.length,
      guarantee: "Mock data: no real audit chain is verified.",
    });
  },

  async exportCsv(filters?: ActivityFilters): Promise<Blob> {
    const rows = mockActivity
      .filter((e) => matches(e, filters))
      .map((e) => [e.created_at, e.actor_id, e.action_type, e.target_type, e.target_id].join(","));
    return new Blob([["created_at,actor_id,action_type,target_type,target_id", ...rows].join("\n")], {
      type: "text/csv",
    });
  },

  purge(before?: string): Promise<{ purged_count: number; before: string }> {
    const cutoff = before ?? now();
    const kept = mockActivity.filter((e) => e.created_at >= cutoff);
    const purged = mockActivity.length - kept.length;
    mockActivity.splice(0, mockActivity.length, ...kept);
    return mock({ purged_count: purged, before: cutoff });
  },

  getContractFeed(contractId: string, skip = 0, limit = 50): Promise<ActivityEntry[]> {
    return mock(mockActivity.filter((e) => e.target_id === contractId).slice(skip, skip + limit));
  },
};

