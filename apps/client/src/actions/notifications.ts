import { mock, mockError, mockNotificationPrefs, mockNotifications } from "./mock-data";

export interface NotificationEntry {
  id: string;
  type: string;
  body: string;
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
  weekly_summary: boolean;
}

export const notificationsActions = {
  // No notifications backend yet (FR-NOT-01). The demo entries in mock-data
  // point at contracts real accounts don't have and gave every new account a
  // fake unread badge, so the inbox stays empty until the endpoint exists.
  getInbox(): Promise<NotificationInbox> {
    return mock({ notifications: [], unread_count: 0 });
  },

  markRead(id: string): Promise<NotificationEntry> {
    const entry = mockNotifications.find((n) => n.id === id);
    if (!entry) return Promise.reject(mockError("Notification not found", 404));
    entry.read = true;
    return mock(entry);
  },

  markAllRead(): Promise<{ marked_read: number }> {
    const unread = mockNotifications.filter((n) => !n.read);
    unread.forEach((n) => (n.read = true));
    return mock({ marked_read: unread.length });
  },

  getPreferences(): Promise<NotificationPreferences> {
    return mock(mockNotificationPrefs);
  },

  updatePreferences(
    prefs: Partial<NotificationPreferences>
  ): Promise<NotificationPreferences> {
    Object.assign(mockNotificationPrefs, prefs);
    return mock(mockNotificationPrefs);
  },
};
