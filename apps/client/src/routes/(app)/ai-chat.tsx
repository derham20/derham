import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useChatThreads } from "@/actions/hooks/use-chat-threads";
import { ChatHistory } from "@/components/ai-chat/chat-history";
import { ChatPanel } from "@/components/ai-chat/chat-panel";
import { useHeader } from "@/stores/header";

export const Route = createFileRoute("/(app)/ai-chat")({
  validateSearch: (search: Record<string, unknown>): { contract?: string; thread?: string } => ({
    contract: typeof search.contract === "string" ? search.contract : undefined,
    thread: typeof search.thread === "string" ? search.thread : undefined,
  }),
  component: RouteComponent,
});

// Not crypto.randomUUID: that only exists in secure contexts (https or localhost).
const newThreadId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function RouteComponent() {
  useHeader("AI Legal Assistant");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { threads, saveThread, renameThread, deleteThread } = useChatThreads();

  // A fresh chat before its first message has no `thread` in the URL yet.
  const [draftId] = useState(newThreadId);
  const threadId = search.thread ?? draftId;
  const thread = threads.find((t) => t.id === threadId);

  return (
    <div className="grid h-[calc(95vh-5rem)] grid-cols-[16rem_1fr] gap-4">
      <ChatHistory
        threads={threads}
        activeId={thread ? threadId : ""}
        onSelect={(t) => navigate({ search: { thread: t.id, contract: t.contractId } })}
        onNewChat={() => navigate({ search: { thread: newThreadId(), contract: search.contract } })}
        onRename={renameThread}
        onDelete={(id) => {
          deleteThread(id);
          if (id === threadId) navigate({ search: { thread: newThreadId(), contract: search.contract } });
        }}
      />
      <ChatPanel
        key={threadId}
        threadId={threadId}
        thread={thread}
        contractId={search.contract}
        onContractChange={(contract) => navigate({ search: (prev) => ({ ...prev, contract }) })}
        onSave={(saved) => {
          saveThread(saved);
          // Gives a new chat its URL, unless the user has already moved to another one.
          navigate({ search: (prev) => (prev.thread ? prev : { ...prev, thread: saved.id }), replace: true });
        }}
      />
    </div>
  );
}
