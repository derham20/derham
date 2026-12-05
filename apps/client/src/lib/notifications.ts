import type { ParseKeys } from "i18next";
import type { NotificationCenterStatus } from "@/components/application/notification-center/notification-center";
import { t } from "@/i18n";

type TitleKey = Extract<ParseKeys, `notifications.type.${string}`>;

/** How each backend notification type reads: its title, whether it is about you directly (the "Mentions" tab:
 *  something asked of you or done to your work or access), and its tone. */
// Titles are translation keys, read when shown.
const TYPES: Record<string, { title: TitleKey; direct?: boolean; status?: NotificationCenterStatus }> = {
  "contract.extracted": { title: "notifications.type.contract_extracted", status: "success" },
  "contract.extraction_failed": { title: "notifications.type.contract_extraction_failed", status: "error" },
  "contract.checked": { title: "notifications.type.contract_checked", status: "success" },
  "contract.check_failed": { title: "notifications.type.contract_check_failed", status: "error" },
  "contract.review_requested": { title: "notifications.type.contract_review_requested", direct: true, status: "information" },
  "contract.approved": { title: "notifications.type.contract_approved", direct: true, status: "success" },
  "contract.rejected": { title: "notifications.type.contract_rejected", direct: true, status: "error" },
  "contract.changes_requested": { title: "notifications.type.contract_changes_requested", direct: true, status: "information" },
  "contract.signed": { title: "notifications.type.contract_signed", direct: true, status: "success" },
  "contract.assigned": { title: "notifications.type.contract_assigned", direct: true, status: "information" },
  "policy.published": { title: "notifications.type.policy_published" },
  "policy.discovery_done": { title: "notifications.type.policy_discovery_done", status: "success" },
  "policy.discovery_failed": { title: "notifications.type.policy_discovery_failed", status: "error" },
  "member.added": { title: "notifications.type.member_added", direct: true, status: "information" },
  "member.joined": { title: "notifications.type.member_joined", status: "information" },
  "member.role_changed": { title: "notifications.type.member_role_changed", direct: true, status: "information" },
  "member.removed": { title: "notifications.type.member_removed", direct: true },
};

export function notificationMeta(type: string) {
  const known = TYPES[type];
  return {
    // An unknown type still reads as words, not a code: "contract.archived" -> "Contract archived".
    title: known ? t(known.title) : type.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase()),
    direct: known?.direct ?? false,
    status: known?.status ?? ("neutral" as NotificationCenterStatus),
  };
}
