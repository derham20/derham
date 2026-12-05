import type { NotificationCenterStatus } from "@/components/application/notification-center/notification-center";

/** How each backend notification type reads: its title, whether it is about you directly (the "Mentions" tab:
 *  something asked of you or done to your work or access), and its tone. */
const TYPES: Record<string, { title: string; direct?: boolean; status?: NotificationCenterStatus }> = {
  "contract.extracted": { title: "Contract read", status: "success" },
  "contract.extraction_failed": { title: "Reading stopped", status: "error" },
  "contract.checked": { title: "Compliance check done", status: "success" },
  "contract.check_failed": { title: "Compliance check stopped", status: "error" },
  "contract.review_requested": { title: "Review requested", direct: true, status: "information" },
  "contract.approved": { title: "Contract approved", direct: true, status: "success" },
  "contract.rejected": { title: "Contract rejected", direct: true, status: "error" },
  "contract.changes_requested": { title: "Changes requested", direct: true, status: "information" },
  "contract.signed": { title: "Contract signed", direct: true, status: "success" },
  "contract.assigned": { title: "Contract shared with you", direct: true, status: "information" },
  "policy.published": { title: "Policy published" },
  "policy.discovery_done": { title: "Policies found", status: "success" },
  "policy.discovery_failed": { title: "Policy discovery stopped", status: "error" },
  "member.added": { title: "Added to a team", direct: true, status: "information" },
  "member.joined": { title: "New teammate", status: "information" },
  "member.role_changed": { title: "Role changed", direct: true, status: "information" },
  "member.removed": { title: "Removed from a team", direct: true },
};

export function notificationMeta(type: string) {
  const known = TYPES[type];
  return {
    // An unknown type still reads as words, not a code: "contract.archived" -> "Contract archived".
    title: known?.title ?? type.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase()),
    direct: known?.direct ?? false,
    status: known?.status ?? ("neutral" as NotificationCenterStatus),
  };
}
