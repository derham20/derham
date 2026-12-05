import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export interface LlmProviderHealth {
  reachable: boolean;
  error?: string;
  note?: string;
  models_available?: string[];
  missing_models?: string[];
}

export interface ServiceHealth {
  reachable: boolean;
  error?: string;
}

export interface LlmHealthResponse {
  provider: string;
  model: string | null;
  embed_model: string;
  llm: LlmProviderHealth;
  qdrant: ServiceHealth;
  hermes: ServiceHealth;
}

export const healthActions = {
  getLlmHealth(): Promise<LlmHealthResponse> {
    return api.get<LlmHealthResponse>("/health/llm");
  },
};

const LLM_HEALTH_POLL_MS = 30_000;

export function useLlmHealth() {
  return useQuery({
    queryKey: ["health", "llm"],
    queryFn: () => healthActions.getLlmHealth(),
    refetchInterval: LLM_HEALTH_POLL_MS,
    staleTime: LLM_HEALTH_POLL_MS,
    retry: 1,
  });
}

export function useAiActionsDisabled(): { disabled: boolean; reason?: string } {
  const { data } = useLlmHealth();
  if (data && !data.llm.reachable) {
    return {
      disabled: true,
      reason: data.llm.error || data.llm.note || `The ${data.provider} model is unreachable right now.`,
    };
  }
  return { disabled: false };
}

export function useAiChatDisabled(): { disabled: boolean; reason?: string } {
  const { data } = useLlmHealth();
  if (data && !data.hermes.reachable) {
    return {
      disabled: true,
      reason: data.hermes.error || "The AI legal assistant is unreachable right now.",
    };
  }
  return { disabled: false };
}
