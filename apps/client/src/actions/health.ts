import { mock } from "./mock-data";

export interface LlmProviderHealth {
  reachable: boolean;
  error?: string;
  note?: string;
  models_available?: string[];
  missing_models?: string[];
}

export interface QdrantHealth {
  reachable: boolean;
  error?: string;
}

export interface HermesHealth {
  reachable: boolean;
  error?: string;
}

export interface LlmHealthResponse {
  provider: string;
  model: string | null;
  embed_model: string;
  llm: LlmProviderHealth;
  qdrant: QdrantHealth;
  // AI Chat's engine (FR-AI-10) — separate from the LLM_PROVIDER pipeline
  // agents use, so the chat UI can disable itself independently.
  hermes: HermesHealth;
}

export const healthActions = {
  async getLlmHealth(): Promise<LlmHealthResponse> {
    return mock({
      provider: "mock",
      model: "mock",
      embed_model: "mock",
      llm: { reachable: true },
      qdrant: { reachable: true },
      hermes: { reachable: true },
    });
  },
};
