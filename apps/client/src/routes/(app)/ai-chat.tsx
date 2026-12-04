import { PlusIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useChatThread, useChatThreads } from "@/actions/hooks/use-chat-threads";
import { ChatHistory } from "@/components/ai-chat/chat-history";
import { ChatPanel } from "@/components/ai-chat/chat-panel";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { Button } from "@/components/ui/button";
import { useHeader } from "@/stores/header";

export const Route = createFileRoute("/(app)/ai-chat")({
  validateSearch: (search: Record<string, unknown>): { contract?: string; thread?: string } => ({
    contract: typeof search.contract === "string" ? search.contract : undefined,
    thread: typeof search.thread === "string" ? search.thread : undefined,
  }),
  component: RouteComponent,
});

// Keys a new chat's panel until the server names the chat.
// Not crypto.randomUUID: that only exists in secure contexts (https or localhost).
const newDraftKey = () => `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const PANEL = "flex min-h-0 flex-col rounded-xl border bg-card shadow-island";

function RouteComponent() {
  useHeader("AI Legal Assistant");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { threads, isLoading, isError, renameThread, deleteThread } = useChatThreads();
  const threadId = search.thread;

  // A new chat has no id until its first message: the server gives it one, and it goes in the URL. The panel
  // keeps its key through that, so the answer streaming in isn't cut off.
  const [draftKey, setDraftKey] = useState(newDraftKey);
  const [bornId, setBornId] = useState<string>();
  const bornHere = !!threadId && threadId === bornId;
  const saved = useChatThread(threadId && !bornHere ? threadId : undefined);

  // Leaving the chat that started here (another chat, Back): the next new chat gets a fresh panel.
  useEffect(() => {
    if (bornId && bornId !== threadId) {
      setBornId(undefined);
      setDraftKey(newDraftKey());
    }
    // Only when the URL moves: the session event sets bornId just before the URL catches up.
  }, [threadId]);

  const startNewChat = (contract?: string) => {
    setDraftKey(newDraftKey());
    navigate({ search: { contract } });
  };

  let panel: ReactNode;
  if (!threadId || bornHere) {
    panel = (
      <ChatPanel
        key={draftKey}
        contractId={search.contract}
        onContractChange={startNewChat}
        onSessionStarted={(id) => {
          setBornId(id);
          navigate({ search: (prev) => ({ ...prev, thread: id }), replace: true });
        }}
      />
    );
  } else if (saved.data) {
    panel = (
      <ChatPanel
        key={threadId}
        sessionId={threadId}
        initialMessages={saved.data.messages}
        contractId={saved.data.thread.contractId}
        // A chat keeps the contract it is about: another one starts a new chat.
        onContractChange={startNewChat}
        onSessionStarted={() => {}}
      />
    );
  } else if (saved.isError) {
    panel = (
      <section aria-label="Conversation" className={`${PANEL} items-center justify-center gap-3 p-6 text-center`}>
        <WarningCircleIcon className="size-8 text-destructive" />
        <p className="text-sm text-muted-foreground">This chat couldn't be opened. It may have been deleted.</p>
        <Button variant="outline" onClick={() => startNewChat(search.contract)}>
          <PlusIcon />
          Start a new chat
        </Button>
      </section>
    );
  } else {
    panel = (
      <section
        aria-label="Opening the chat"
        aria-busy="true"
        role="status"
        className={`${PANEL} mx-auto w-full gap-6 p-6`}
      >
        {/* Shaped like the thread: a question, an answer, a longer answer */}
        <Skeleton className="h-10 w-1/2 self-end rounded-xl" />
        <Skeleton className="h-24 w-3/4 rounded-xl" />
        <Skeleton className="h-32 w-2/3 rounded-xl" />
      </section>
    );
  }

  return (
    <div className="grid h-[calc(95vh-5rem)] grid-cols-[16rem_1fr] gap-4">
      <ChatHistory
        threads={threads}
        isLoading={isLoading}
        isError={isError}
        activeId={threadId ?? ""}
        onSelect={(t) => navigate({ search: { thread: t.id, contract: t.contractId } })}
        onNewChat={() => startNewChat(search.contract)}
        onRename={renameThread}
        onDelete={(id) => {
          deleteThread(id);
          if (id === threadId) startNewChat(search.contract);
        }}
      />
      {panel}
    </div>
  );
}
