import { create } from "zustand";
import type { Message } from "@/components/ai-chat/types";

/**
 * The conversations open in this tab, kept outside the chat panel. Switching to another chat no longer cuts an
 * answer off: it keeps streaming here, and the chat shows it (still coming, or finished) when you come back.
 * Keyed by the chat's id; a new chat starts under a draft key and moves to its id once the server gives it one.
 */
export interface LiveChat {
  messages: Message[];
  sending: boolean;
  contractId?: string;
  /** Stops this chat's answer (the Stop button), at once and on the server too. */
  abort: AbortController | null;
}

interface ChatStreamsState {
  chats: Record<string, LiveChat>;
  patch: (key: string, patch: Partial<LiveChat>) => void;
  /** A new chat got its id: the same conversation, now under that id. */
  move: (from: string, to: string) => void;
  /** Logging out: every answer stops and nothing is kept for the next person. */
  clear: () => void;
}

const EMPTY: LiveChat = { messages: [], sending: false, abort: null };

export const useChatStreams = create<ChatStreamsState>((set) => ({
  chats: {},
  patch: (key, patch) => set((s) => ({ chats: { ...s.chats, [key]: { ...(s.chats[key] ?? EMPTY), ...patch } } })),
  move: (from, to) =>
    set((s) => {
      if (!s.chats[from] || from === to) return s;
      const { [from]: chat, ...rest } = s.chats;
      return { chats: { ...rest, [to]: chat } };
    }),
  clear: () =>
    set((s) => {
      Object.values(s.chats).forEach((c) => c.abort?.abort());
      return { chats: {} };
    }),
}));
