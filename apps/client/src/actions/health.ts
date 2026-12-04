import { api } from "./api";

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
  // `qdrant` reports the vector store, pgvector since the Algerian law corpus; `hermes` is the chat engine.
  async getLlmHealth(): Promise<LlmHealthResponse> {
    return api.get<LlmHealthResponse>("/health/llm");
  },
};
