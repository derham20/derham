import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BellIcon } from "@phosphor-icons/react";
import { formatDistanceToNowStrict, isToday, isYesterday } from "date-fns";
import { notificationsActions, type NotificationEntry } from "@/actions/notifications";
import {
  NotificationCenter,
  type NotificationCenterItem,
} from "@/components/application/notification-center/notification-center";

const inboxKey = ["notifications", "inbox"];

const TYPE_LABEL: Record<string, string> = {
  approval_request: "Review requested",
  comment: "New comment",
};

/** Backend inbox entry → BoardUI notification card. Requests and comments involve you directly. */
function toItem(n: NotificationEntry): NotificationCenterItem {
  const date = new Date(n.created_at);
  const direct = n.type === "approval_request" || n.type === "comment";
  return {
    id: n.id,
    category: direct ? "mentions" : "system",
    group: isToday(date) ? "Today" : isYesterday(date) ? "Yesterday" : "Earlier",
    title: TYPE_LABEL[n.type] ?? n.type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
    description: n.body,
    timestamp: formatDistanceToNowStrict(date),
    unread: !n.read,
    status: n.type === "approval_request" ? "information" : "neutral",
    actions: n.link ? [{ id: "open", label: "Open", variant: "secondary" }] : undefined,
  };
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data } = useQuery({
    queryKey: inboxKey,
    queryFn: notificationsActions.getInbox,
    refetchInterval: 30_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsActions.markRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inboxKey }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsActions.markAllRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inboxKey }),
  });

  // Close on outside click and Escape (subscriptions to the document).
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unread_count ?? 0;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative flex size-10 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BellIcon className="size-5" />
        {unreadCount > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-white"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        // Phones: a full-width sheet under the header. sm+: a dropdown under the bell.
        <div className="fixed inset-x-3 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[400px]">
          <NotificationCenter
            notifications={notifications.map(toItem)}
            className="max-w-none"
            emptyMessage="You're all caught up."
            onMarkAllRead={() => markAllReadMutation.mutate()}
            onAction={(id) => {
              const n = notifications.find((x) => x.id === id);
              if (!n) return;
              if (!n.read) markReadMutation.mutate(n.id);
              setOpen(false);
              if (n.link) navigate({ to: n.link });
            }}
          />
        </div>
      )}
    </div>
  );
}
