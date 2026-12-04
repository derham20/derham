import type { EditProposal } from "@/actions/copilot";
import { EditProposalCard } from "./edit-proposal-card";
import { ArrowsClockwiseIcon, WarningCircleIcon, WrenchIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { AgentThinking } from "./agent-thinking";
import { RichBlockView } from "./rich-block";
import type { Message } from "./types";

export function toolCallLabel(name: string): string {
  const labels: Record<string, string> = {
    list_my_contracts: "Looking at your contracts",
    get_contract: "Reading the contract",
    search_clauses: "Searching the clauses",
    search_policies: "Searching your policies",
    search_algerian_law: "Searching Algerian law",
    get_article: "Reading the law article",
    propose_edit: "Drafting an edit",
  };
  return labels[name] || `Calling ${name}`;
}

function formatTime(at: number) {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ChatMessage({
  message,
  onRetry,
  onProposalChange,
}: {
  message: Message;
  onRetry?: () => void;
  onProposalChange?: (proposal: EditProposal) => void;
}) {
  if (message.role === "user") {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="group flex flex-col items-end gap-1"
      >
        <div dir="auto" className="max-w-[80%] rounded-xl bg-muted px-4 py-2.5 text-sm whitespace-pre-wrap text-pretty">
          {message.content}
        </div>
        <span className="px-1 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
          {formatTime(message.createdAt)}
        </span>
      </motion.div>
    );
  }

  const waiting = message.isStreaming && !message.content;
  const lastTool = message.toolCalls?.at(-1);

  return (
    <div className="group flex gap-3">
      <img src="/logo-square.svg" alt="" className="size-7 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
        {!!message.toolCalls?.length && !waiting && (
          <ul className="flex flex-col gap-1">
            {message.toolCalls.map((call, index) => (
              <li key={index} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <WrenchIcon className="size-3" />
                {toolCallLabel(call.name)}
              </li>
            ))}
          </ul>
        )}

        {waiting ? (
          <AgentThinking label={lastTool ? toolCallLabel(lastTool.name) : "Thinking"} />
        ) : (
          message.content && (
            <div
              dir="auto"
              className="max-w-prose text-sm whitespace-pre-wrap text-pretty"
              aria-live={message.isStreaming ? "polite" : undefined}
            >
              {message.content}
              {message.isStreaming && (
                <span className="ms-0.5 -mb-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-current" />
              )}
            </div>
          )
        )}

        {!!message.proposals?.length && (
          <div className="flex max-w-prose flex-col gap-2">
            {message.proposals.map((p) => (
              <EditProposalCard key={p.id} proposal={p} onChange={(next) => onProposalChange?.(next)} />
            ))}
          </div>
        )}

        {message.richBlock && <RichBlockView block={message.richBlock} />}

        {message.error && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
            <WarningCircleIcon className="size-3.5" />
            {message.error}
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry} className="ms-1">
                <ArrowsClockwiseIcon />
                Retry
              </Button>
            )}
          </div>
        )}

        {!message.isStreaming && (
          <span className="text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
            {formatTime(message.createdAt)}
          </span>
        )}
      </div>
    </div>
  );
}
