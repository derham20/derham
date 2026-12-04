import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  notificationSocketUrl,
  type NotificationInbox,
  type NotificationMessage,
} from "@/actions/notifications";
import { notificationMeta } from "@/lib/notifications";

export const notificationKeys = {
  inbox: ["notifications", "inbox"] as const,
};

const MAX_RETRY_MS = 30_000;

/**
 * FR-NOT-01: one socket while signed in. Each pushed notification goes straight into the bell's inbox and pops
 * a toast. A dropped socket reconnects with backoff (1s, 2s, 4s… up to 30s) and then re-reads the inbox, so
 * nothing sent while it was away is missed.
 */
export function useNotificationStream(enabled: boolean) {
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    if (!enabled) return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;

    const connect = () => {
      socket = new WebSocket(notificationSocketUrl());
      socket.onopen = () => {
        if (failures > 0) void queryClient.invalidateQueries({ queryKey: notificationKeys.inbox });
        failures = 0;
      };
      socket.onmessage = (event) => {
        let message: NotificationMessage;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.type !== "notification") return;
        const n = message.notification;
        const box = queryClient.getQueryData<NotificationInbox>(notificationKeys.inbox);
        if (box) {
          if (!box.notifications.some((x) => x.id === n.id)) {
            queryClient.setQueryData<NotificationInbox>(notificationKeys.inbox, {
              notifications: [n, ...box.notifications],
              unread_count: box.unread_count + (n.read ? 0 : 1),
            });
          }
        } else {
          void queryClient.invalidateQueries({ queryKey: notificationKeys.inbox });
        }
        const { title, status } = notificationMeta(n.type);
        const show = status === "error" ? toast.error : status === "success" ? toast.success : toast;
        show(title, {
          id: n.id, // one toast per notification, even if it arrives twice (a second tab, a reconnect)
          description: n.body,
          action: n.link ? { label: "Open", onClick: () => router.history.push(n.link!) } : undefined,
        });
      };
      socket.onclose = () => {
        if (stopped) return;
        failures += 1;
        retry = setTimeout(connect, Math.min(MAX_RETRY_MS, 1000 * 2 ** (failures - 1)));
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [enabled, queryClient, router]);
}
