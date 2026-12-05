import { ChatCircleDotsIcon, CircleNotchIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useState, type KeyboardEvent } from "react";
import type { ChatThread } from "@/actions/hooks/use-chat-threads";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";

/** Compact ages for a narrow rail: now, 34m, 5h, 3d, then a date. */
function shortAge(at: number) {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** The previous chats, a rail beside the conversation (BoardUI agent-chat history). */
export function ChatHistory({
  threads,
  isLoading,
  isError,
  activeId,
  onSelect,
  onNewChat,
  onRename,
  onDelete,
  className,
  answeringIds = [],
}: {
  className?: string;
  /** Chats whose answer is still coming in (in the background, if you're elsewhere). */
  answeringIds?: string[];
  threads: ChatThread[];
  isLoading: boolean;
  isError: boolean;
  activeId: string;
  onSelect: (thread: ChatThread) => void;
  onNewChat: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <aside
      aria-label="Previous chats"
      className={cn("flex min-h-0 flex-col gap-4 rounded-xl border bg-card p-3 shadow-island", className)}
    >
      <Button variant="outline" onClick={onNewChat} className="w-full justify-start">
        <PlusIcon />
        New chat
      </Button>

      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">Recent</p>
        {isLoading ? (
          <ListSkeleton label="Loading your chats" rows={4} className="px-1" />
        ) : isError ? (
          <p role="alert" className="px-3 text-sm text-destructive text-pretty">
            Your chats couldn't be loaded. Reload the page to try again.
          </p>
        ) : threads.length === 0 ? (
          <p className="px-3 text-sm text-muted-foreground text-pretty">
            No chats yet. Your conversations show up here.
          </p>
        ) : (
          threads.map((thread) => (
            <ThreadRow
              key={thread.id}
              thread={thread}
              active={thread.id === activeId}
              answering={answeringIds.includes(thread.id)}
              onSelect={() => onSelect(thread)}
              onRename={(title) => onRename(thread.id, title)}
              onDelete={() => onDelete(thread.id)}
            />
          ))
        )}
      </div>
    </aside>
  );
}

function ThreadRow({
  thread,
  active,
  answering,
  onSelect,
  onRename,
  onDelete,
}: {
  thread: ChatThread;
  active: boolean;
  answering: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(thread.title);
  const { confirm, confirmDialog } = useConfirm({
    title: "Delete this chat?",
    description: `"${thread.title}" and its messages will be deleted for good.`,
    destructive: true,
  });

  const commit = () => {
    const next = draft.trim();
    if (next && next !== thread.title) onRename(next);
    setRenaming(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") {
      setDraft(thread.title);
      setRenaming(false);
    }
  };

  if (renaming) {
    return (
      <input
        aria-label="Chat name"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        onFocus={(e) => e.currentTarget.select()}
        className="h-9 rounded-full border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-orange-700/60"
      />
    );
  }

  const iconButton =
    "flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none";

  return (
    <div
      className={cn(
        "group relative flex items-center rounded-full transition-colors duration-300",
        !active && "hover:bg-muted",
      )}
    >
      {/* Glides from the previous chat to this one, like the nav's active bar. */}
      {active && (
        <motion.span
          layoutId="active-chat-thread"
          aria-hidden
          transition={{ type: "spring", stiffness: 400, damping: 30 }}
          className="absolute inset-0 rounded-full bg-primary/10 ring-1 ring-primary/25 ring-inset"
        />
      )}
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "page" : undefined}
        className="relative flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full ps-3 pe-2 text-start focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none"
      >
        <ChatCircleDotsIcon
          weight={active ? "fill" : "regular"}
          className={cn("size-4 shrink-0 transition-colors duration-300", active ? "text-orange-700" : "text-muted-foreground")}
        />
        <span dir="auto" className={cn("min-w-0 flex-1 truncate text-sm", active ? "font-medium text-foreground" : "text-foreground/80")}>
          {thread.title}
        </span>
        {answering ? (
          <span className="flex shrink-0 items-center group-focus-within:opacity-0 group-hover:opacity-0" title="Still answering">
            <CircleNotchIcon className="size-3.5 animate-spin text-orange-700" />
            <span className="sr-only">Still answering</span>
          </span>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums group-focus-within:opacity-0 group-hover:opacity-0">
            {shortAge(thread.updatedAt)}
          </span>
        )}
      </button>

      {/* Takes the age's place on hover or keyboard focus. */}
      <div className="absolute end-1 z-10 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <button
          type="button"
          aria-label={`Rename ${thread.title}`}
          onClick={() => {
            setDraft(thread.title);
            setRenaming(true);
          }}
          className={iconButton}
        >
          <PencilSimpleIcon className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label={`Delete ${thread.title}`}
          onClick={async () => {
            if (await confirm()) onDelete();
          }}
          className={cn(iconButton, "hover:text-destructive")}
        >
          <TrashIcon className="size-3.5" />
        </button>
      </div>
      {confirmDialog}
    </div>
  );
}
