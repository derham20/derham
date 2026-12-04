import { useHeader } from "@/stores/header";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { CircleNotchIcon, PlusIcon, TrashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { MessageList } from "@/components/ai-chat/message-list";
import { SuggestedQuestions } from "@/components/ai-chat/suggested-questions";
import { ChatInput } from "@/components/ai-chat/chat-input";
import { ContractPicker } from "@/components/ai-chat/contract-picker";
import { SessionPicker } from "@/components/ai-chat/session-picker";
import { parseRichBlock } from "@/components/ai-chat/parse-rich-block";
import type { Message, ToolCallTrace } from "@/components/ai-chat/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { useConfirm } from "@/components/ui/confirm";
import { chatActions, type StoredChatMessage } from "@/actions/chat";
import { useAiChatDisabled } from "@/actions/hooks/use-health";
import {
  chatKeys,
  useChatSession,
  useChatSessions,
  useDeleteChatSession,
} from "@/actions/hooks/use-chat";

export const Route = createFileRoute("/(app)/ai-chat")({
  validateSearch: (search: Record<string, unknown>): { contract?: string; session?: string } => ({
    contract: typeof search.contract === "string" ? search.contract : undefined,
    session: typeof search.session === "string" ? search.session : undefined,
  }),
  component: RouteComponent,
});

const NO_ANSWER = "I couldn't find anything to answer that.";

function welcomeMessage(): Message {
  return {
    id: "welcome",
    role: "assistant",
    content:
      "Hi! Ask me about your contracts or your policy library — I'll look things up for you and cite exactly what I found, nothing invented.",
    timestamp: new Date(),
  };
}

// A saved message as the chat shows it: the assistant's sources block becomes its cards again.
function toMessage(m: StoredChatMessage): Message {
  const { text, richBlock } =
    m.role === "assistant" ? parseRichBlock(m.content) : { text: m.content, richBlock: null };
  return {
    id: `s-${m.id}`,
    role: m.role,
    content: m.role === "assistant" && !text && !m.error ? NO_ANSWER : text,
    timestamp: new Date(m.created_at),
    toolCalls: m.tool_calls.length ? m.tool_calls : undefined,
    richBlock: richBlock ?? undefined,
    error: m.error ?? undefined,
  };
}

function RouteComponent() {
  useHeader("AI Legal Assistant");
  const { contract: contractId, session: sessionId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { disabled: chatDisabled, reason: chatDisabledReason } = useAiChatDisabled();
  const sessions = useChatSessions();
  const stored = useChatSession(sessionId);
  const deleteSession = useDeleteChatSession();
  const { confirm, confirmDialog } = useConfirm({
    title: "Delete this conversation?",
    description: "Its messages are deleted for good. Your contracts and policies are not affected.",
    destructive: true,
  });

  const [messages, setMessages] = useState<Message[]>([welcomeMessage()]);
  // The saved conversation whose messages are on screen ("" for a new one).
  const [shownId, setShownId] = useState("");
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const restoredScopes = useRef(new Set<string>());
  const previousSession = useRef(sessionId);
  const scope = contractId ?? "";

  // Opening the chat brings back the latest conversation for this "Ask about" scope, once.
  useEffect(() => {
    if (sessionId) {
      restoredScopes.current.add(scope);
      return;
    }
    if (!sessions.data || restoredScopes.current.has(scope)) return;
    restoredScopes.current.add(scope);
    const latest = sessions.data.find((s) => (s.contract_id ?? "") === scope);
    if (latest) navigate({ search: { contract: contractId, session: latest.id }, replace: true });
  }, [sessions.data, sessionId, scope, contractId, navigate]);

  // A saved conversation, once loaded, replaces what is on screen (it keeps the contract it was about).
  useEffect(() => {
    const data = stored.data;
    if (!sessionId || !data || data.id !== sessionId || shownId === sessionId) return;
    setShownId(sessionId);
    setMessages([welcomeMessage(), ...data.messages.map(toMessage)]);
    if ((data.contract_id ?? undefined) !== contractId) {
      navigate({ search: { contract: data.contract_id ?? undefined, session: sessionId }, replace: true });
    }
  }, [stored.data, sessionId, shownId, contractId, navigate]);

  // Leaving a conversation (New chat, another scope, Back): start blank.
  useEffect(() => {
    if (previousSession.current && !sessionId) {
      setShownId("");
      setMessages([welcomeMessage()]);
    }
    previousSession.current = sessionId;
  }, [sessionId]);

  const opening = !!sessionId && sessionId !== shownId && !stored.isError;
  const restoring = !sessionId && sessions.isLoading;
  const openFailed = !!sessionId && sessionId !== shownId && stored.isError;

  const startNewChat = () => navigate({ search: { contract: contractId } });

  const sendMessage = async (text: string) => {
    if (!text || isSending) return;

    const userMessage: Message = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date(),
    };
    const assistantId = `a-${Date.now()}`;
    const assistantMessage: Message = {
      id: assistantId,
      role: "assistant",
      content: "",
      timestamp: new Date(),
      isStreaming: true,
    };

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setIsSending(true);

    let rawContent = "";
    const toolCalls: ToolCallTrace[] = [];

    const updateAssistant = (patch: Partial<Message>) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m))
      );
    };

    try {
      for await (const event of chatActions.streamChat(text, { contractId, sessionId })) {
        if (event.type === "session" && event.session_id) {
          if (event.session_id !== sessionId) {
            // The first message saved a new conversation: keep its id in the URL, so a reload reopens it.
            setShownId(event.session_id);
            void navigate({
              search: { contract: contractId, session: event.session_id },
              replace: true,
            });
          }
        } else if (event.type === "tool_call" && event.name) {
          toolCalls.push({ name: event.name, arguments: event.arguments });
          updateAssistant({ toolCalls: [...toolCalls] });
        } else if (event.type === "token" && event.text) {
          rawContent += event.text;
          const { text: displayText, richBlock } = parseRichBlock(rawContent);
          updateAssistant({ content: displayText, richBlock: richBlock ?? undefined });
        } else if (event.type === "error") {
          updateAssistant({
            isStreaming: false,
            error: event.message || "The assistant couldn't answer that.",
          });
        } else if (event.type === "done") {
          const { text: displayText, richBlock } = parseRichBlock(rawContent);
          updateAssistant({
            content: displayText || NO_ANSWER,
            richBlock: richBlock ?? undefined,
            isStreaming: false,
          });
        }
      }
    } catch (err) {
      updateAssistant({
        isStreaming: false,
        error: err instanceof Error ? err.message : "The assistant couldn't answer that.",
      });
    } finally {
      setIsSending(false);
      void queryClient.invalidateQueries({ queryKey: chatKeys.all });
    }
  };

  const handleSend = () => {
    const text = input.trim();
    if (!text) return;
    setInput("");
    void sendMessage(text);
  };

  const handleRetry = () => {
    // Drops the failed turn (question and error) and asks the same question again.
    const failed = messages[messages.length - 1];
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    setMessages((prev) => prev.filter((m) => m.id !== failed.id && m.id !== lastUser.id));
    void sendMessage(lastUser.content);
  };

  const handleDelete = async () => {
    if (!sessionId || !(await confirm())) return;
    deleteSession.mutate(sessionId, { onSuccess: () => startNewChat() });
  };

  const lastMessage = messages[messages.length - 1];
  const showRetry = lastMessage?.role === "assistant" && !!lastMessage.error && !opening;
  const isNewChat = !sessionId && messages.length === 1;

  return (
    <div className="h-[calc(95vh-5rem)] flex flex-col">
      {confirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-muted-foreground">Ask about</p>
          <ContractPicker
            contractId={contractId}
            disabled={isSending}
            onChange={(id) => navigate({ search: { contract: id } })}
          />
        </div>
        <div className="flex items-center gap-2">
          <SessionPicker
            sessionId={sessionId}
            sessions={sessions.data}
            isLoading={sessions.isLoading}
            isError={sessions.isError}
            disabled={isSending}
            onChange={(s) =>
              navigate({ search: { contract: s.contract_id ?? undefined, session: s.id } })
            }
          />
          <Button
            variant="outline"
            onClick={startNewChat}
            disabled={isSending || isNewChat}
            title={isNewChat ? "This is already a new conversation" : undefined}
          >
            <PlusIcon />
            New chat
          </Button>
          {sessionId && (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleDelete}
              disabled={isSending || deleteSession.isPending}
              aria-label="Delete this conversation"
              title="Delete this conversation"
            >
              {deleteSession.isPending ? <CircleNotchIcon className="animate-spin" /> : <TrashIcon />}
            </Button>
          )}
        </div>
      </div>

      {openFailed ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
          <WarningCircleIcon className="size-8 text-destructive" />
          <p className="text-sm text-muted-foreground">
            This conversation couldn't be opened. It may have been deleted.
          </p>
          <Button variant="outline" onClick={startNewChat}>
            <PlusIcon />
            Start a new chat
          </Button>
        </div>
      ) : opening || restoring ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Opening the conversation"
          className="flex-1 flex flex-col gap-4 mb-4 px-1"
        >
          {/* Shaped like the thread: an answer, a question, a longer answer */}
          <Skeleton className="h-16 w-2/3 rounded-2xl" />
          <Skeleton className="h-10 w-1/2 rounded-2xl self-end" />
          <Skeleton className="h-24 w-3/4 rounded-2xl" />
        </div>
      ) : (
        <MessageList messages={messages} />
      )}

      {showRetry && (
        <div className="mb-2">
          <button
            onClick={handleRetry}
            className="text-xs text-primary hover:underline"
          >
            Retry
          </button>
        </div>
      )}

      <div>
        {messages.length === 1 && !opening && !restoring && (
          <SuggestedQuestions
            onSelect={(question) => {
              setInput(question);
              textareaRef.current?.focus();
            }}
          />
        )}

        <ChatInput
          input={input}
          setInput={setInput}
          onSend={handleSend}
          isSending={isSending}
          disabled={chatDisabled || opening || restoring}
          disabledReason={opening || restoring ? "Opening the conversation…" : chatDisabledReason}
          textareaRef={textareaRef}
        />
      </div>
    </div>
  );
}
