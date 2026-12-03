import { mock } from "./mock-data";

export type ChatEventType = "token" | "tool_call" | "error" | "done";

export interface ChatEvent {
  type: ChatEventType;
  // token
  text?: string;
  // tool_call
  name?: string;
  arguments?: string;
  // error
  message?: string;
  code?: number;
}

export const chatActions = {
  /** Streams a canned answer word by word, as the real SSE chat did. */
  async *streamChat(message: string, contractId?: string): AsyncGenerator<ChatEvent> {
    const answer =
      `This is a mock reply (no backend is connected). You asked: "${message}"` +
      (contractId ? ` about contract ${contractId}.` : ".");
    for (const word of answer.split(/(?<= )/)) {
      yield await mock({ type: "token" as const, text: word }, 40);
    }
    yield { type: "done" };
  },
};
