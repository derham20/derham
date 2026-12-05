import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { extractErrorMessage } from "@/actions/api";
import { chatActions, type ChatSession, type StoredChatMessage } from "@/actions/chat";
import type { EditProposal } from "@/actions/copilot";
import { useChatStreams } from "@/stores/chat-streams";
import { parseRichBlock } from "@/components/ai-chat/parse-rich-block";
import type { Message } from "@/components/ai-chat/types";

/**
 * Saved AI chats, kept on the server per user (/chat/sessions). The chat stream saves them itself: the first
 * message creates the chat, and both sides of every turn are stored, so nothing here writes messages.
 */

export interface ChatThread {
  id: string;
  title: string;
  /** The contract the chat is about; it keeps that scope for its whole life. */
  contractId?: string;
  contractName?: string;
  updatedAt: number;
}

export const chatKeys = {
  all: ["chat"] as const,
  threads: () => [...chatKeys.all, "threads"] as const,
  thread: (id: string) => [...chatKeys.all, "thread", id] as const,
};

const NO_ANSWER = "I couldn't find anything to answer that.";
/** Where an earlier build kept chats in this browser; cleared on logout. */
const LEGACY_PREFIX = "derham:chat-threads:";

function toThread(s: ChatSession): ChatThread {
  return {
    id: s.id,
    title: s.title,
    contractId: s.contract_id ?? undefined,
    contractName: s.contract_name ?? undefined,
    updatedAt: Date.parse(s.updated_at),
  };
}

/** A saved message as the chat shows it: the assistant's sources block becomes its cards again. */
function toMessage(m: StoredChatMessage): Message {
  const { text, richBlock } = m.role === "assistant" ? parseRichBlock(m.content) : { text: m.content, richBlock: null };
  return {
    id: `s-${m.id}`,
    role: m.role,
    content: m.role === "assistant" && !text && !m.error ? NO_ANSWER : text,
    createdAt: Date.parse(m.created_at),
    toolCalls: m.tool_calls.length ? m.tool_calls : undefined,
    richBlock: richBlock ?? undefined,
    error: m.error ?? undefined,
  };
}

/** FR-AI-13: each proposal back on the answer that made it: the first one saved after it (an answer is saved when
 *  its stream ends, after the proposals it made). */
function withProposals(messages: Message[], proposals: EditProposal[]): Message[] {
  const out = messages.map((m) => ({ ...m }));
  for (const p of proposals) {
    const at = Date.parse(p.created_at);
    const owner =
      out.find((m) => m.role === "assistant" && m.createdAt >= at) ?? [...out].reverse().find((m) => m.role === "assistant");
    if (owner) owner.proposals = [...(owner.proposals ?? []), p];
  }
  return out;
}

/** Forgets the signed-in user's chats on logout, so the next user never sees them. */
export function clearChatThreads(queryClient: QueryClient) {
  queryClient.removeQueries({ queryKey: chatKeys.all });
  useChatStreams.getState().clear(); // answers still coming stop, and nothing stays for the next person
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(LEGACY_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage blocked: nothing was kept there either.
  }
}

export function useChatThreads() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: chatKeys.threads(),
    queryFn: () => chatActions.listSessions(),
    select: (sessions) => sessions.map(toThread),
  });

  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => chatActions.renameSession(id, title),
    // The rail shows the new name at once; a failure puts the old one back.
    onMutate: async ({ id, title }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.threads() });
      const before = queryClient.getQueryData<ChatSession[]>(chatKeys.threads());
      queryClient.setQueryData<ChatSession[]>(chatKeys.threads(), (sessions) =>
        sessions?.map((s) => (s.id === id ? { ...s, title } : s)),
      );
      return { before };
    },
    onError: (error, _, context) => {
      queryClient.setQueryData(chatKeys.threads(), context?.before);
      toast.error(extractErrorMessage(error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: chatKeys.threads() }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => chatActions.deleteSession(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: chatKeys.thread(id) });
      void queryClient.invalidateQueries({ queryKey: chatKeys.threads() });
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  return {
    threads: list.data ?? [],
    isLoading: list.isLoading,
    isError: list.isError,
    renameThread: (id: string, title: string) => rename.mutate({ id, title }),
    deleteThread: (id: string) => remove.mutate(id),
  };
}

/** One saved chat with its messages, to reopen it. Off while there is none to load. */
export function useChatThread(id?: string) {
  return useQuery({
    queryKey: chatKeys.thread(id ?? ""),
    queryFn: () => chatActions.getSession(id!),
    enabled: !!id,
    retry: false,
    select: (session) => ({
      thread: toThread(session),
      messages: withProposals(session.messages.map(toMessage), session.proposals ?? []),
    }),
  });
}
