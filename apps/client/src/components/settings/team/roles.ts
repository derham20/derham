import type { OrgRole } from "@/actions/organizations";
import type { ChipColor } from "@/components/base/badges/chip";

export const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  legal: "Legal",
  member: "Member",
};

export const ROLES = Object.keys(ROLE_LABELS) as OrgRole[];

/** Owners carry the brand tint; the rest stay quiet. Always shown with the label, never color alone. */
export const ROLE_CHIP: Record<OrgRole, ChipColor> = {
  owner: "orange",
  legal: "blue",
  member: "soft",
};
