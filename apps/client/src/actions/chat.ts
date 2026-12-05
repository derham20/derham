import { api, BASE_URL, query } from "./api";
import type { EditProposal } from "./copilot";

export type ChatEventType = "session" | "token" | "tool_call" | "edit_proposal" | "error" | "done";

export interface ChatEvent {
  type: ChatEventType;
  // session: the saved conversation this turn belongs to (sent first)
  session_id?: string;
  title?: string;
  // token
  text?: string;
  // tool_call
  name?: string;
  arguments?: string;
  // edit_proposal (FR-AI-13): an edit shown as a card to accept or reject
  proposal?: EditProposal;
  // error
  message?: string;
  code?: number;
}

// A saved conversation (GET /chat/sessions): the user's own, scoped to one contract or to everything.
export interface ChatSession {
  id: string;
  contract_id: string | null;
  contract_name: string | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface StoredChatMessage {
  id: number;
  role: "user" | "assistant";
  // The assistant's text as streamed, with its ```derham sources block.
  content: string;
  tool_calls: { name: string; arguments: string }[];
  error: string | null;
  created_at: string;
}

export interface ChatSessionDetail extends ChatSession {
  messages: StoredChatMessage[];
  /** The edits proposed in this conversation, oldest first (FR-AI-13). */
  proposals?: EditProposal[];
}

// One SSE frame -> its event; comments and keep-alives have no data line.
function parseFrame(frame: string): ChatEvent | null {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    return JSON.parse(data) as ChatEvent;
  } catch {
    return null;
  }
}

export const chatActions = {
  listSessions: (limit?: number) => api.get<ChatSession[]>(`/chat/sessions${query({ limit })}`),
  getSession: (id: string) => api.get<ChatSessionDetail>(`/chat/sessions/${id}`),
  renameSession: (id: string, title: string) => api.patch<ChatSession>(`/chat/sessions/${id}`, { title }),
  deleteSession: (id: string) => api.delete<{ detail: string }>(`/chat/sessions/${id}`),

  /**
   * POST /chat/stream: the legal assistant answers one message over SSE, grounded in the Algerian law corpus.
   * The first event is `session`: the saved conversation (a new one unless `sessionId` continues one, whose
   * contract scope then wins). Every turn ends with `done` or `error`; a dropped connection is reported too.
   * Leaving the loop early (Stop, closing the chat) closes the connection, so the server stops answering and
   * saves what it had written.
   */
  async *streamChat(
    message: string,
    { contractId, sessionId, signal }: { contractId?: string; sessionId?: string; signal?: AbortSignal } = {}
  ): AsyncGenerator<ChatEvent> {
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}/chat/stream`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message, contract_id: contractId ?? null, session_id: sessionId ?? null }),
        signal,
      });
    } catch {
      yield { type: "error", message: "Can't reach the server", code: 0 };
      return;
    }
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => null);
      yield { type: "error", message: data?.error?.message ?? (res.statusText || "Chat failed"), code: res.status };
      return;
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let finished = false;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value.replace(/\r\n/g, "\n");
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const event = parseFrame(buffer.slice(0, sep));
          buffer = buffer.slice(sep + 2);
          if (!event) continue;
          if (event.type === "done" || event.type === "error") finished = true;
          yield event;
        }
      }
    } catch {
      // the connection dropped mid-answer: reported below
    } finally {
      if (!finished) await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (!finished) {
      yield { type: "error", message: "The connection to the assistant was interrupted", code: 0 };
    }
  },
};
