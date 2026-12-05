import { PlusIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useChatThread, useChatThreads } from "@/actions/hooks/use-chat-threads";
import { ChatHistory } from "@/components/ai-chat/chat-history";
import { ChatPanel } from "@/components/ai-chat/chat-panel";
import { DocumentPane } from "@/components/ai-chat/document-pane";
import { useCopilot } from "@/stores/copilot";
import { useChatStreams } from "@/stores/chat-streams";
import { useShallow } from "zustand/react/shallow";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
  // A chat still answering (or answered) in this tab opens from what's live, without waiting for the server copy.
  const live = useChatStreams((st) => (threadId ? st.chats[threadId] : undefined));
  const answering = useChatStreams(
    useShallow((st) => Object.entries(st.chats).filter(([, c]) => c.sending).map(([id]) => id)),
  );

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
  } else if (saved.data || live) {
    panel = (
      <ChatPanel
        key={threadId}
        sessionId={threadId}
        initialMessages={saved.data?.messages}
        contractId={saved.data?.thread.contractId ?? live?.contractId}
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

  // FR-AI-13: a chat about a contract shows it live beside the conversation (so does one the assistant proposes an
  // edit to). The history rail narrows to make room.
  const scoped = threadId && !bornHere ? (saved.data?.thread.contractId ?? live?.contractId) : search.contract;
  const proposed = useCopilot((st) => st.proposals.at(-1)?.contract_id);
  const preview = scoped ?? proposed;
  const reduceMotion = useReducedMotion();

  return (
    // Always three columns, the document's empty until a contract is chosen: their widths animate, so the chat
    // narrows smoothly while the document slides in (gaps are margins, so a closed column leaves none).
    <div
      className="grid h-[calc(95vh-5rem)] transition-[grid-template-columns] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
      style={{ gridTemplateColumns: preview ? "13rem minmax(0,1fr) 1.15fr" : "16rem minmax(0,1fr) 0fr" }}
    >
      <ChatHistory
        className="me-4"
        threads={threads}
        isLoading={isLoading}
        isError={isError}
        activeId={threadId ?? ""}
        answeringIds={answering}
        onSelect={(t) => navigate({ search: { thread: t.id, contract: t.contractId } })}
        onNewChat={() => startNewChat(search.contract)}
        onRename={renameThread}
        onDelete={(id) => {
          deleteThread(id);
          if (id === threadId) startNewChat(search.contract);
        }}
      />
      {panel}
      <div className="min-w-0 overflow-hidden">
        {/* Choosing a contract swipes its document in; another one swipes the first out, then itself in. */}
        <AnimatePresence mode="wait">
          {preview && (
            <motion.div
              key={preview}
              className="ms-4 flex h-full min-h-0 flex-col"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 72 }}
              animate={{ opacity: 1, x: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 72, transition: { duration: 0.22, ease: "easeIn" } }}
            >
              <DocumentPane contractId={preview} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
