import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowSquareOutIcon,
  ArrowsClockwiseIcon,
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  NotePencilIcon,
  PaperPlaneRightIcon,
  PlusIcon,
  StopIcon,
  WarningCircleIcon,
  WrenchIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  chatActions,
  parseRichBlock,
  toolCallLabel,
  type ChatMessageItem,
  type RichBlock,
  type ToolCallTrace,
} from "@/actions/chat";
import { useAiChatDisabled } from "@/actions/health";
import { Button, Chip } from "@/components/ui/primitives";
import { insertAtCursorTrackChanges } from "@/lib/office";

const CONTRACT_QUESTIONS = [
  "Summarize this contract's key risks under Algerian law",
  "Are payment terms and penalties compliant with Algerian rules?",
  "What mandatory clauses are missing in this contract?",
];

const GENERAL_QUESTIONS = [
  "What are the mandatory clauses under Algerian Law 18-07 on personal data?",
  "What notice period applies to commercial termination in Algeria?",
  "Summarize my organization's confidentiality rules",
];

interface ChatViewProps {
  contractId: string | null;
  contractName: string | null;
  isWordHost: boolean;
  pendingPrompt: string | null;
  onConsumePendingPrompt: () => void;
}

function extractInsertableClauseText(raw: string): string {
  const fenced = raw.match(/```(?:\w+)?\n([\s\S]*?)```/);
  if (fenced && fenced[1].trim().length > 20) {
    return fenced[1].trim();
  }
  return raw.trim();
}

export function ChatView({
  contractId,
  contractName,
  isWordHost,
  pendingPrompt,
  onConsumePendingPrompt,
}: ChatViewProps) {
  const queryClient = useQueryClient();
  const { disabled: chatDisabled, reason: chatDisabledReason } = useAiChatDisabled();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [manualNewChat, setManualNewChat] = useState(false);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);

  const sessionRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stoppedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const loadedContractRef = useRef<string | null>(null);
  // Bumped by every send, "New chat" and contract switch: a stream or resume from an older run must not write.
  const runRef = useRef(0);

  const { data: sessions } = useQuery({
    queryKey: ["chat", "sessions"],
    queryFn: () => chatActions.listSessions(30),
  });

  // Reset local state when switching contracts so threads never cross-bleed.
  useEffect(() => {
    if (loadedContractRef.current === contractId) return;
    loadedContractRef.current = contractId;
    runRef.current++;
    abortRef.current?.abort();
    setManualNewChat(false);
    setSessionId(null);
    sessionRef.current = null;
    setMessages([]);
  }, [contractId]);

  // Auto-resume the latest saved conversation for this contract (unless user started a fresh chat).
  useEffect(() => {
    if (!contractId || manualNewChat || sessionRef.current || !sessions) return;
    const latest = sessions.find((s) => s.contract_id === contractId);
    if (!latest) return;

    let cancelled = false;
    const run = runRef.current;
    chatActions
      .getSession(latest.id)
      .then((detail) => {
        if (cancelled || sessionRef.current || runRef.current !== run) return;
        sessionRef.current = detail.id;
        setSessionId(detail.id);
        setMessages(
          detail.messages.map((m) => {
            const parsed = parseRichBlock(m.content);
            return {
              id: `m-${m.id}`,
              role: m.role,
              content: parsed.text,
              richBlock: parsed.richBlock ?? undefined,
              toolCalls: m.tool_calls,
              error: m.error ?? undefined,
              createdAt: new Date(m.created_at).getTime(),
            };
          })
        );
      })
      .catch(() => {
        // Ignore resume errors; user can still send a fresh message.
      });

    return () => {
      cancelled = true;
    };
  }, [contractId, manualNewChat, sessions]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isSending]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const stopStreaming = () => {
    stoppedRef.current = true;
    abortRef.current?.abort();
  };

  const sendMessage = async (text: string, history: ChatMessageItem[]) => {
    const trimmed = text.trim();
    if (!trimmed || isSending || chatDisabled) return;

    const now = Date.now();
    const userMessage: ChatMessageItem = {
      id: `u-${now}`,
      role: "user",
      content: trimmed,
      createdAt: now,
    };
    let assistant: ChatMessageItem = {
      id: `a-${now}`,
      role: "assistant",
      content: "",
      isStreaming: true,
      createdAt: now,
    };

    const run = ++runRef.current;
    const base = [...history, userMessage];
    const updateAssistant = (patch: Partial<ChatMessageItem>) => {
      if (runRef.current !== run) return;
      assistant = { ...assistant, ...patch };
      setMessages([...base, assistant]);
    };

    stoppedRef.current = false;
    abortRef.current = new AbortController();
    setMessages([...base, assistant]);
    setIsSending(true);

    let rawContent = "";
    const toolCalls: ToolCallTrace[] = [];

    try {
      for await (const event of chatActions.streamChat(trimmed, {
        contractId,
        sessionId: sessionRef.current,
        signal: abortRef.current.signal,
      })) {
        if (stoppedRef.current) break;

        if (event.type === "session" && event.session_id) {
          if (runRef.current === run && event.session_id !== sessionRef.current) {
            sessionRef.current = event.session_id;
            setSessionId(event.session_id);
          }
          void queryClient.invalidateQueries({ queryKey: ["chat", "sessions"] });
        } else if (event.type === "tool_call" && event.name) {
          toolCalls.push({ name: event.name, arguments: event.arguments });
          updateAssistant({ toolCalls: [...toolCalls] });
        } else if (event.type === "token" && event.text) {
          rawContent += event.text;
          const parsed = parseRichBlock(rawContent);
          updateAssistant({ content: parsed.text, richBlock: parsed.richBlock ?? undefined });
        } else if (event.type === "error") {
          updateAssistant({ error: event.message || "The assistant couldn't answer that." });
        } else if (event.type === "done") {
          const parsed = parseRichBlock(rawContent);
          updateAssistant({
            content: parsed.text || "I couldn't find anything to answer that.",
            richBlock: parsed.richBlock ?? undefined,
          });
        }
      }

      if (stoppedRef.current) {
        updateAssistant({ content: assistant.content || "Stopped before answering." });
      }
    } catch (err) {
      updateAssistant({ error: err instanceof Error ? err.message : "Failed to stream response" });
    } finally {
      updateAssistant({ isStreaming: false });
      setIsSending(false);
      void queryClient.invalidateQueries({ queryKey: ["chat", "sessions"] });
    }
  };

  // Trigger Draft-in-Chat prompt passed from a missing_clause finding.
  useEffect(() => {
    if (!pendingPrompt || isSending || chatDisabled) return;
    onConsumePendingPrompt();
    void sendMessage(pendingPrompt, messages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  const handleNewChat = () => {
    stopStreaming();
    runRef.current++;
    setManualNewChat(true);
    sessionRef.current = null;
    setSessionId(null);
    setMessages([]);
  };

  const handleRetry = () => {
    const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
    if (lastUserIndex === -1) return;
    void sendMessage(messages[lastUserIndex].content, messages.slice(0, lastUserIndex));
  };

  const suggested = contractId ? CONTRACT_QUESTIONS : GENERAL_QUESTIONS;

  return (
    <div className="flex h-full flex-col">
      {/* Scope bar */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200/70 bg-white/80 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Chip color={contractId ? "orange" : "gray"} className="max-w-[195px] truncate">
            {contractId ? `Scoped: ${contractName || "Contract"}` : "General Algerian law"}
          </Chip>
          {sessionId && (
            <span className="text-[10px] text-muted-foreground">Saved</span>
          )}
        </div>
        <button
          type="button"
          onClick={handleNewChat}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-neutral-100 hover:text-foreground"
        >
          <PlusIcon className="size-3" />
          New chat
        </button>
      </div>

      {/* Messages area */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="space-y-3 pt-2">
            <div className="rounded-2xl border border-neutral-200/80 bg-white p-3 shadow-island">
              <div className="flex items-center gap-2">
                <img src="/logo-square.svg" alt="" className="size-6" />
                <div>
                  <div className="text-xs font-semibold text-foreground">Derham Legal Assistant</div>
                  <div className="text-[11px] text-muted-foreground">
                    Grounded in your policies & JORADP corpus
                  </div>
                </div>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {contractId
                  ? "Ask questions about this contract, missing clauses, or applicable Algerian law articles."
                  : "Ask about Algerian codes, JORADP regulations, or your organization's compliance policies."}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="px-0.5 text-[11px] font-medium text-muted-foreground">Try asking</div>
              {suggested.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={chatDisabled || isSending}
                  onClick={() => void sendMessage(q, messages)}
                  className="block w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-left text-xs text-foreground transition hover:border-orange-300 hover:bg-orange-50/40 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isWordHost={isWordHost}
              onRetry={!msg.isStreaming ? handleRetry : undefined}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-neutral-200/80 bg-white p-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = input.trim();
            if (!text) return;
            setInput("");
            void sendMessage(text, messages);
          }}
          className="flex items-end gap-1.5 rounded-2xl border border-neutral-200 bg-neutral-50 p-1.5 focus-within:border-orange-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-orange-500/20"
        >
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                const text = input.trim();
                if (!text || isSending || chatDisabled) return;
                setInput("");
                void sendMessage(text, messages);
              }
            }}
            disabled={chatDisabled}
            placeholder={
              chatDisabled
                ? chatDisabledReason || "AI assistant unavailable"
                : contractId
                  ? "Ask about this contract or Algerian law…"
                  : "Ask about Algerian law or policies…"
            }
            dir="auto"
            className="max-h-24 min-h-8 flex-1 resize-none bg-transparent px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground"
          />

          {isSending ? (
            <Button
              variant="danger"
              size="icon"
              onClick={stopStreaming}
              title="Stop generating"
              aria-label="Stop generating"
              className="size-8"
            >
              <StopIcon weight="fill" className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              disabled={!input.trim() || chatDisabled}
              disabledReason={chatDisabled ? chatDisabledReason : undefined}
              title="Send message"
              aria-label="Send message"
              className="size-8"
            >
              <PaperPlaneRightIcon weight="fill" className="size-3.5" />
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  isWordHost,
  onRetry,
}: {
  message: ChatMessageItem;
  isWordHost: boolean;
  onRetry?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [inserting, setInserting] = useState(false);

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div
          dir="auto"
          className="max-w-[88%] rounded-2xl rounded-br-sm bg-neutral-200/80 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-foreground"
        >
          {message.content}
        </div>
      </div>
    );
  }

  const waiting = message.isStreaming && !message.content;
  const lastTool = message.toolCalls?.at(-1);
  const insertable = message.content ? extractInsertableClauseText(message.content) : "";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(insertable);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy text");
    }
  };

  const handleInsert = async () => {
    if (!insertable) return;
    setInserting(true);
    try {
      const res = await insertAtCursorTrackChanges(insertable);
      if (res.ok) {
        toast.success("Inserted at Word cursor in Track Changes");
      } else {
        toast.error(res.reason || "Could not insert into Word");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to insert into Word");
    } finally {
      setInserting(false);
    }
  };

  return (
    <div className="flex items-start gap-2">
      <img src="/logo-square.svg" alt="" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1.5">
        {!!message.toolCalls?.length && !waiting && (
          <ul className="space-y-0.5">
            {message.toolCalls.map((call, idx) => (
              <li key={idx} className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <WrenchIcon className="size-3 shrink-0" />
                <span className="truncate">{toolCallLabel(call.name)}</span>
              </li>
            ))}
          </ul>
        )}

        {waiting ? (
          <div className="inline-flex items-center gap-2 py-0.5">
            <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-orange-600" aria-hidden>
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeDasharray="24 80"
                pathLength={100}
                strokeLinecap="round"
                className="agent-thinking-comet"
              />
            </svg>
            <span className="agent-thinking-label text-xs font-medium">
              {lastTool ? toolCallLabel(lastTool.name) : "Thinking…"}
            </span>
          </div>
        ) : (
          message.content && (
            <div
              dir="auto"
              className="rounded-2xl rounded-tl-sm border border-neutral-200/80 bg-white px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-foreground shadow-2xs"
            >
              {message.content}
              {message.isStreaming && (
                <span className="ms-0.5 -mb-0.5 inline-block h-3 w-1 animate-pulse bg-orange-600" />
              )}
            </div>
          )
        )}

        {message.richBlock && <CompactRichBlock block={message.richBlock} />}

        {message.error && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
            <WarningCircleIcon className="size-3.5 shrink-0" />
            <span className="flex-1">{message.error}</span>
            {onRetry && (
              <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-medium underline">
                <ArrowsClockwiseIcon className="size-3" />
                Retry
              </button>
            )}
          </div>
        )}

        {!message.isStreaming && message.content && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <Button
              variant="outline"
              size="xs"
              disabled={!isWordHost || inserting}
              disabledReason={!isWordHost ? "Open inside Microsoft Word to insert at cursor." : undefined}
              onClick={handleInsert}
            >
              <NotePencilIcon className="size-3" />
              {inserting ? "Inserting…" : "Insert at cursor"}
            </Button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground hover:bg-neutral-100 hover:text-foreground"
            >
              {copied ? <CheckIcon className="size-3 text-green-700" /> : <CopyIcon className="size-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function CompactRichBlock({ block }: { block: RichBlock }) {
  if (block.type === "search_results" && block.results.length > 0) {
    return (
      <div className="space-y-1.5">
        {block.results.map((result, index) => (
          <a
            key={index}
            href={result.url}
            target="_blank"
            rel="noreferrer"
            className="block rounded-xl border border-neutral-200 bg-white p-2 transition hover:border-orange-300"
          >
            <div className="flex items-start gap-1.5">
              <GlobeIcon className="mt-0.5 size-3.5 shrink-0 text-orange-700" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="truncate text-[11px] font-semibold text-foreground">{result.title}</span>
                  <ArrowSquareOutIcon className="size-3 shrink-0 text-muted-foreground" />
                </div>
                {result.snippet && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground" dir="auto">
                    {result.snippet}
                  </p>
                )}
              </div>
            </div>
          </a>
        ))}
      </div>
    );
  }

  if (block.type === "diagram" && block.items.length > 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-2.5">
        {block.title && <div className="mb-2 text-[11px] font-semibold text-foreground">{block.title}</div>}
        <ol className="space-y-2 border-s border-neutral-200 ps-3">
          {block.items.map((item, idx) => (
            <li key={idx} className="relative">
              <span className="absolute -start-[16.5px] top-1 size-2 rounded-full bg-orange-500" />
              <div className="text-[11px] font-medium text-foreground">{item.label}</div>
              {item.date && <div className="text-[10px] text-muted-foreground">{item.date}</div>}
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return null;
}
