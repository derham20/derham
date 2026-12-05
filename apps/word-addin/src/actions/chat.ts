import { api, extractErrorMessage, query, streamSse } from "./api";

export type ChatEventType = "session" | "token" | "tool_call" | "error" | "done";

export interface ChatEvent {
  type: ChatEventType;
  session_id?: string;
  title?: string;
  text?: string;
  name?: string;
  arguments?: string;
  message?: string;
  code?: number;
}

export interface ChatSession {
  id: string;
  contract_id: string | null;
  contract_name: string | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ToolCallTrace {
  name: string;
  arguments?: string;
}

export interface StoredChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  tool_calls: { name: string; arguments: string }[];
  error: string | null;
  created_at: string;
}

export interface ChatSessionDetail extends ChatSession {
  messages: StoredChatMessage[];
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet?: string;
}

export interface SearchResultsBlock {
  type: "search_results";
  results: SearchResultItem[];
}

export interface DiagramBlock {
  type: "diagram";
  diagram_type: "timeline";
  title?: string;
  items: { label: string; date?: string }[];
}

export type RichBlock = SearchResultsBlock | DiagramBlock;

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  richBlock?: RichBlock;
  toolCalls?: ToolCallTrace[];
  isStreaming?: boolean;
  error?: string;
  createdAt: number;
}

const DERHAM_BLOCK_RE = /```derham\s*([\s\S]*?)```/;

export function parseRichBlock(raw: string): { text: string; richBlock: RichBlock | null } {
  const match = raw.match(DERHAM_BLOCK_RE);
  if (!match) return { text: raw, richBlock: null };

  const text = (raw.slice(0, match.index) + raw.slice((match.index ?? 0) + match[0].length)).trim();
  try {
    const parsed = JSON.parse(match[1].trim()) as { type?: unknown; results?: unknown; items?: unknown };
    if (parsed?.type === "search_results" && Array.isArray(parsed.results)) {
      return { text, richBlock: parsed as SearchResultsBlock };
    }
    if (parsed?.type === "diagram" && Array.isArray(parsed.items)) {
      return { text, richBlock: parsed as DiagramBlock };
    }
  } catch {
    // Incomplete JSON block mid-stream.
  }
  return { text: raw, richBlock: null };
}

export function toolCallLabel(name: string): string {
  const labels: Record<string, string> = {
    list_my_contracts: "Checking your contracts",
    get_contract: "Reading the contract",
    search_clauses: "Searching contract clauses",
    search_policies: "Searching your policies",
    search_algerian_law: "Searching Algerian law",
    get_article: "Reading law article",
  };
  return labels[name] || `Calling ${name}`;
}

export const chatActions = {
  listSessions: (limit?: number) => api.get<ChatSession[]>(`/chat/sessions${query({ limit })}`),
  getSession: (id: string) => api.get<ChatSessionDetail>(`/chat/sessions/${id}`),

  async *streamChat(
    message: string,
    { contractId, sessionId, signal }: { contractId?: string | null; sessionId?: string | null; signal?: AbortSignal } = {}
  ): AsyncGenerator<ChatEvent> {
    let finished = false;
    try {
      for await (const event of streamSse<ChatEvent>("POST", "/chat/stream", {
        body: {
          message,
          contract_id: contractId ?? null,
          session_id: sessionId ?? null,
        },
        signal,
      })) {
        if (event.type === "done" || event.type === "error") {
          finished = true;
        }
        yield event;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      yield { type: "error", message: extractErrorMessage(err) };
      return;
    }

    if (!finished) {
      yield { type: "error", message: "The connection to the assistant was interrupted", code: 0 };
    }
  },
};
