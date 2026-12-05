import { SparkleIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { chatActions } from "@/actions/chat";
import { chatKeys } from "@/actions/hooks/use-chat-threads";
import { useAiChatDisabled } from "@/actions/hooks/use-health";
import { ChatInput } from "./chat-input";
import { ContractPicker } from "./contract-picker";
import { MessageList } from "./message-list";
import { parseRichBlock } from "./parse-rich-block";
import { SuggestedQuestions } from "./suggested-questions";
import type { Message, ToolCallTrace } from "./types";
import type { EditProposal } from "@/actions/copilot";
import { useCopilot } from "@/stores/copilot";

/**
 * One conversation. Mounted per chat, so switching chats starts from that
 * chat's saved messages. The server saves every turn; a new chat gets its id
 * from the first answer's `session` event. Leaving mid-answer stops the
 * stream, and the server keeps what had been written.
 */
export function ChatPanel({
  sessionId,
  initialMessages,
  contractId,
  onContractChange,
  onSessionStarted,
}: {
  /** The saved chat; none for a new one until its first message. */
  sessionId?: string;
  initialMessages?: Message[];
  contractId?: string;
  onContractChange: (contractId: string | undefined) => void;
  onSessionStarted: (sessionId: string) => void;
}) {
  const queryClient = useQueryClient();
  const { disabled: chatDisabled, reason: chatDisabledReason } = useAiChatDisabled();
  const [messages, setMessages] = useState<Message[]>(initialMessages ?? []);
  const session = useRef(sessionId);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const stopped = useRef(false);
  // Cuts the stream at once (not at its next event), so the server stops answering too.
  const abort = useRef<AbortController | null>(null);
  const stop = () => {
    stopped.current = true;
    abort.current?.abort();
  };

  useEffect(() => stop, []);

  // FR-AI-13: what became of each proposal (accepted, rejected…), kept apart from the messages: an answer still
  // streaming re-renders its message from its own copy, which must not undo a decision made meanwhile.
  const [decided, setDecided] = useState<Record<string, EditProposal>>({});
  const updateProposal = (next: EditProposal) => setDecided((prev) => ({ ...prev, [next.id]: next }));
  const shown = messages.map((m) =>
    m.proposals?.some((p) => decided[p.id]) ? { ...m, proposals: m.proposals.map((p) => decided[p.id] ?? p) } : m,
  );

  // The preview beside the chat marks this conversation's proposals; leaving the chat clears them.
  const setProposals = useCopilot((st) => st.setProposals);
  const allProposals = shown.flatMap((m) => m.proposals ?? []);
  const proposalsKey = allProposals.map((p) => `${p.id}:${p.status}`).join(",");
  useEffect(() => {
    setProposals(allProposals);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposalsKey, setProposals]);
  useEffect(() => () => useCopilot.getState().reset(), []);

  const sendMessage = async (text: string, history: Message[]) => {
    if (!text || isSending) return;
    const now = Date.now();
    const userMessage: Message = { id: `u-${now}`, role: "user", content: text, createdAt: now };
    let assistant: Message = { id: `a-${now}`, role: "assistant", content: "", createdAt: now, isStreaming: true };

    const base = [...history, userMessage];
    const show = (patch: Partial<Message>) => {
      assistant = { ...assistant, ...patch };
      setMessages([...base, assistant]);
    };

    stopped.current = false;
    abort.current = new AbortController();
    setMessages([...base, assistant]);
    setIsSending(true);

    let rawContent = "";
    const toolCalls: ToolCallTrace[] = [];

    try {
      for await (const event of chatActions.streamChat(text, {
        contractId,
        sessionId: session.current,
        signal: abort.current.signal,
      })) {
        if (stopped.current) break;
        if (event.type === "session" && event.session_id) {
          // Saved on the server from here on: a new chat shows up in the history rail now.
          if (event.session_id !== session.current) {
            session.current = event.session_id;
            onSessionStarted(event.session_id);
          }
          void queryClient.invalidateQueries({ queryKey: chatKeys.threads() });
        } else if (event.type === "edit_proposal" && event.proposal) {
          show({ proposals: [...(assistant.proposals ?? []), event.proposal] });
        } else if (event.type === "tool_call" && event.name) {
          toolCalls.push({ name: event.name, arguments: event.arguments });
          show({ toolCalls: [...toolCalls] });
        } else if (event.type === "token" && event.text) {
          rawContent += event.text;
          const { text: displayText, richBlock } = parseRichBlock(rawContent);
          show({ content: displayText, richBlock: richBlock ?? undefined });
        } else if (event.type === "error") {
          show({ error: event.message || "The assistant couldn't answer that." });
        } else if (event.type === "done") {
          const { text: displayText, richBlock } = parseRichBlock(rawContent);
          show({ content: displayText || "I couldn't find anything to answer that.", richBlock: richBlock ?? undefined });
        }
      }
      if (stopped.current) show({ content: assistant.content || "Stopped before answering." });
    } catch (err) {
      show({ error: err instanceof Error ? err.message : "The assistant couldn't answer that." });
    } finally {
      show({ isStreaming: false });
      setIsSending(false);
      useCopilot.getState().setSelection(null); // the proposals now mark what the selection asked about
      void queryClient.invalidateQueries({ queryKey: chatKeys.all });
    }
  };

  const handleSend = () => {
    const text = input.trim();
    if (!text) return;
    setInput("");
    void sendMessage(text, messages);
  };

  // Drops the failed turn and asks the same question again.
  const handleRetry = () => {
    const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
    if (lastUserIndex === -1) return;
    void sendMessage(messages[lastUserIndex].content, messages.slice(0, lastUserIndex));
  };

  // The preview's selection actions (FR-AI-13): sent at once, or put in the box for the user to finish the question.
  const outbox = useCopilot((st) => st.outbox);
  useEffect(() => {
    const next = outbox ? useCopilot.getState().takeOutbox() : null;
    if (!next) return;
    if (next.send && !isSending) {
      void sendMessage(next.text, messages);
    } else {
      setInput(next.text);
      inputRef.current?.focus();
    }
    // Only a new request runs this: the message list and sending state are read as they are then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outbox]);

  return (
    <section aria-label="Conversation" className="flex min-h-0 flex-col rounded-xl border bg-card shadow-island">
      <div className="flex items-center justify-end gap-3 border-b px-4 py-3">
        <span className="text-sm text-muted-foreground">Ask about</span>
        <ContractPicker contractId={contractId} onChange={onContractChange} />
      </div>

      {messages.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10">
            <SparkleIcon weight="fill" className="size-6 text-orange-700" />
          </div>
          <h2 className="font-title text-xl font-bold text-balance">What do you want to know?</h2>
          <p className="max-w-md text-sm text-muted-foreground text-pretty">
            Ask about your contracts or your policy library. I look things up and cite what I found, nothing invented.
          </p>
        </div>
      ) : (
        <MessageList messages={shown} onRetry={handleRetry} onProposalChange={updateProposal} />
      )}

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pb-6">
        {messages.length === 0 && (
          <SuggestedQuestions
            onSelect={(question) => {
              setInput(question);
              inputRef.current?.focus();
            }}
          />
        )}
        <ChatInput
          input={input}
          setInput={setInput}
          onSend={handleSend}
          onStop={stop}
          isSending={isSending}
          disabled={chatDisabled}
          disabledReason={chatDisabledReason}
          inputRef={inputRef}
        />
      </div>
    </section>
  );
}
