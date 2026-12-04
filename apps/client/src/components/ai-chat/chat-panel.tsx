import { SparkleIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { chatActions } from "@/actions/chat";
import type { ChatThread } from "@/actions/hooks/use-chat-threads";
import { useAiChatDisabled } from "@/actions/hooks/use-health";
import { ChatInput } from "./chat-input";
import { ContractPicker } from "./contract-picker";
import { MessageList } from "./message-list";
import { parseRichBlock } from "./parse-rich-block";
import { SuggestedQuestions } from "./suggested-questions";
import type { Message, ToolCallTrace } from "./types";

const TITLE_MAX = 60;

/**
 * One conversation. Mounted per thread (keyed by its id), so switching chats
 * starts from that thread's saved messages. Leaving mid-answer stops the
 * stream and saves what had arrived.
 */
export function ChatPanel({
  threadId,
  thread,
  contractId,
  onContractChange,
  onSave,
}: {
  threadId: string;
  thread?: ChatThread;
  contractId?: string;
  onContractChange: (contractId: string | undefined) => void;
  onSave: (thread: ChatThread) => void;
}) {
  const { disabled: chatDisabled, reason: chatDisabledReason } = useAiChatDisabled();
  const [messages, setMessages] = useState<Message[]>(thread?.messages ?? []);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const stopped = useRef(false);

  useEffect(
    () => () => {
      stopped.current = true;
    },
    [],
  );

  const save = (saved: Message[]) =>
    onSave({
      id: threadId,
      title: saved[0].content.length > TITLE_MAX ? `${saved[0].content.slice(0, TITLE_MAX)}…` : saved[0].content,
      contractId,
      updatedAt: Date.now(),
      messages: saved,
    });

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
    setMessages([...base, assistant]);
    save(base);
    setIsSending(true);

    let rawContent = "";
    const toolCalls: ToolCallTrace[] = [];

    try {
      for await (const event of chatActions.streamChat(text, contractId)) {
        if (stopped.current) break;
        if (event.type === "tool_call" && event.name) {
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
      save([...base, assistant]);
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
        <MessageList messages={messages} onRetry={handleRetry} />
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
          onStop={() => {
            stopped.current = true;
          }}
          isSending={isSending}
          disabled={chatDisabled}
          disabledReason={chatDisabledReason}
          inputRef={inputRef}
        />
      </div>
    </section>
  );
}
