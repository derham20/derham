import { ContractStatus, type ContractDocument } from "@/actions/contracts";
import type { ChipColor } from "@/components/base/badges/chip";

export const getStatusColor = (status: ContractStatus): string => {
  switch (status) {
    case ContractStatus.DRAFT:
    case ContractStatus.UNDER_REVIEW:
    case ContractStatus.CHANGES_REQUESTED:
      return "bg-amber-500/10 text-amber-700";
    case ContractStatus.APPROVED:
    case ContractStatus.SIGNED:
      return "bg-green-500/10 text-green-600";
    case ContractStatus.REJECTED:
      return "bg-red-500/10 text-red-600";
    case ContractStatus.PROCESSING_FAILED:
      return "bg-orange-500/10 text-orange-600";
    default:
      return "bg-gray-500/10 text-gray-600";
  }
};

/** Pill colour for a status in tables (BoardUI Chip, Derham tint recipe). */
export const STATUS_CHIP: Record<ContractStatus, ChipColor> = {
  [ContractStatus.DRAFT]: "gray",
  [ContractStatus.UNDER_REVIEW]: "yellow",
  [ContractStatus.CHANGES_REQUESTED]: "orange",
  [ContractStatus.APPROVED]: "lime",
  [ContractStatus.SIGNED]: "lime",
  [ContractStatus.REJECTED]: "rose",
  [ContractStatus.PROCESSING_FAILED]: "orange",
};

export const getStatusLabel = (status: ContractStatus): string => {
  switch (status) {
    case ContractStatus.DRAFT:
      return "Draft";
    case ContractStatus.UNDER_REVIEW:
      return "Under Review";
    case ContractStatus.APPROVED:
      return "Approved";
    case ContractStatus.REJECTED:
      return "Rejected";
    case ContractStatus.PROCESSING_FAILED:
      return "Processing Stopped";
    case ContractStatus.SIGNED:
      return "Signed";
    default:
      return status;
  }
};

export const isPendingStatus = (status: ContractStatus): boolean => {
  return (
    status === ContractStatus.DRAFT ||
    status === ContractStatus.UNDER_REVIEW ||
    status === ContractStatus.CHANGES_REQUESTED
  );
};

/** Why a contract's text can't be edited, if it can't: approval completes it (its text is what was approved). */
export const editLockReason = (status: ContractStatus): string | undefined =>
  status === ContractStatus.SIGNED
    ? "A signed contract can't be edited"
    : status === ContractStatus.APPROVED
      ? "Approved, so complete: its text can't change any more"
      : undefined;

export const isCompletedStatus = (status: ContractStatus): boolean => {
  return status === ContractStatus.APPROVED || status === ContractStatus.SIGNED;
};

export const isDiscardedStatus = (status: ContractStatus): boolean => {
  return status === ContractStatus.REJECTED;
};

// FR-PIPE-08: treated means both pipeline stages actually finished — never
// inferred from null clauses/risks (mirrors the backend's treatment-status
// `treated` field, computed from the same two StageState values).
export const isTreated = (contract: Pick<ContractDocument, "extraction" | "compliance">): boolean => {
  return contract.extraction?.status === "done" && contract.compliance?.status === "done";
};
