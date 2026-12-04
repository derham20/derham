import { api, BASE_URL } from "./api";

/** FR-NOT-01: the backend saves each notification and pushes it live on /notifications/ws. */

export interface NotificationEntry {
  id: string;
  /** What happened, e.g. contract.checked, contract.review_requested, member.role_changed. */
  type: string;
  body: string;
  /** The app page it opens, e.g. /contracts/<id>. */
  link: string | null;
  read: boolean;
  created_at: string;
}

export interface NotificationInbox {
  notifications: NotificationEntry[];
  unread_count: number;
}

export interface NotificationPreferences {
  contract_updates: boolean;
  policy_changes: boolean;
  approval_requests: boolean;
}

/** What the socket sends. */
export interface NotificationMessage {
  type: "notification";
  notification: NotificationEntry;
}

/** The socket's address, from the API's: ws(s)://host/notifications/ws, or /api/... on the page's own host. */
export function notificationSocketUrl(): string {
  const base = new URL(BASE_URL, window.location.origin);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  return `${base.toString().replace(/\/$/, "")}/notifications/ws`;
}

export const notificationsActions = {
  getInbox(): Promise<NotificationInbox> {
    return api.get<NotificationInbox>("/notifications");
  },

  markRead(id: string): Promise<NotificationEntry> {
    return api.post<NotificationEntry>(`/notifications/${id}/read`);
  },

  markAllRead(): Promise<{ marked_read: number }> {
    return api.post<{ marked_read: number }>("/notifications/read-all");
  },

  getPreferences(): Promise<NotificationPreferences> {
    return api.get<NotificationPreferences>("/notifications/preferences");
  },

  updatePreferences(prefs: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    return api.patch<NotificationPreferences>("/notifications/preferences", prefs);
  },
};
