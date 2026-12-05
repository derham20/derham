import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { BellIcon } from "@phosphor-icons/react";
import { formatDistanceToNowStrict, isToday, isYesterday } from "@/lib/dates";
import { notificationsActions, type NotificationEntry } from "@/actions/notifications";
import { notificationKeys } from "@/actions/hooks/use-notification-stream";
import {
  NotificationCenter,
  type NotificationCenterItem,
} from "@/components/application/notification-center/notification-center";
import { notificationMeta } from "@/lib/notifications";
import { t } from "@/i18n";

const inboxKey = notificationKeys.inbox;

/** Backend inbox entry → BoardUI notification card. Requests, decisions and access changes involve you directly. */
function toItem(n: NotificationEntry): NotificationCenterItem {
  const date = new Date(n.created_at);
  const { title, direct, status } = notificationMeta(n.type);
  return {
    id: n.id,
    category: direct ? "mentions" : "system",
    group: isToday(date) ? t("notifications.today") : isYesterday(date) ? t("notifications.yesterday") : t("notifications.earlier"),
    title,
    description: n.body,
    timestamp: formatDistanceToNowStrict(date),
    unread: !n.read,
    status,
    actions: n.link ? [{ id: "open", label: t("notifications.open"), variant: "secondary" }] : undefined,
  };
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const router = useRouter();

  // New ones arrive over the socket (useNotificationStream); this is the starting list and a slow safety net.
  const { data } = useQuery({
    queryKey: inboxKey,
    queryFn: notificationsActions.getInbox,
    refetchInterval: 5 * 60_000,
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
        aria-label={unreadCount > 0 ? t("notifications.bellUnread", { count: unreadCount }) : t("notifications.title")}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative flex size-10 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BellIcon className="size-5" />
        {unreadCount > 0 && (
          <span
            aria-hidden
            // Inside the button (the header sits at the very top of the scrolling column, which cuts off anything above
            // it), on the end side so it follows right-to-left layouts.
            className="absolute top-1 end-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-white ring-2 ring-background"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        // Phones: a full-width sheet under the header. sm+: a dropdown under the bell.
        <div className="fixed inset-x-3 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl sm:absolute sm:inset-x-auto sm:top-full sm:end-0 sm:mt-2 sm:w-[400px]">
          <NotificationCenter
            notifications={notifications.map(toItem)}
            className="max-w-none"
            title={t("notifications.title")}
            emptyMessage={t("notifications.empty")}
            onMarkAllRead={() => markAllReadMutation.mutate()}
            onAction={(id) => {
              const n = notifications.find((x) => x.id === id);
              if (!n) return;
              if (!n.read) markReadMutation.mutate(n.id);
              setOpen(false);
              // history.push takes the whole path, query included (e.g. /settings?tab=team).
              if (n.link) router.history.push(n.link);
            }}
          />
        </div>
      )}
    </div>
  );
}
