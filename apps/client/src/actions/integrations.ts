import { mock, mockError, mockIntegrations, mockSyncLogs } from "./mock-data";

export type IntegrationProvider = "webhook" | "hubspot";
export type IntegrationStatus = "connected" | "disconnected" | "error";

export interface Integration {
  provider: IntegrationProvider;
  status: IntegrationStatus;
  config: {
    url?: string | null;
    events?: string[];
  };
  last_synced_at: string | null;
  error: string | null;
}

export type SyncLogStatus = "success" | "retrying" | "failed";

export interface SyncLogEntry {
  id: string;
  provider: IntegrationProvider;
  event_type: string;
  contract_id: string | null;
  status: SyncLogStatus;
  attempt: number;
  response_status: number | null;
  error: string | null;
  created_at: string;
}

// The events a webhook can subscribe to (FR-INT-01) — kept as a plain
// list here rather than importing the backend enum, since this is the
// only place the frontend needs to know the set.
export const WEBHOOK_EVENTS = ["contract.approved", "compliance.completed"] as const;

export const integrationsActions = {
  list(): Promise<Integration[]> {
    return mock(mockIntegrations);
  },

  getLogs(skip = 0, limit = 50): Promise<SyncLogEntry[]> {
    return mock(mockSyncLogs.slice(skip, skip + limit));
  },

  connectWebhook(url: string, events: string[], _secret: string): Promise<Integration> {
    const webhook = integration("webhook");
    Object.assign(webhook, { status: "connected", config: { url, events }, error: null });
    return mock(webhook);
  },

  disconnectWebhook(): Promise<{ status: string }> {
    Object.assign(integration("webhook"), { status: "disconnected", config: {} });
    return mock({ status: "disconnected" });
  },

  getHubspotAuthorizeUrl(): Promise<{ authorize_url: string }> {
    return Promise.reject(mockError("HubSpot isn't available in the mock frontend"));
  },

  disconnectHubspot(): Promise<{ status: string }> {
    Object.assign(integration("hubspot"), { status: "disconnected", config: {} });
    return mock({ status: "disconnected" });
  },

  syncContract(_contractId: string): Promise<{ status: string }> {
    return mock({ status: "queued" });
  },
};

function integration(provider: IntegrationProvider): Integration {
  return mockIntegrations.find((i) => i.provider === provider)!;
}
