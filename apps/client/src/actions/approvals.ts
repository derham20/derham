import { mock, mockApprovals, mockError, mockUser, newId, now } from "./mock-data";

export type ApprovalStatus = "pending" | "approved" | "changes_requested";

export interface Approval {
  id: string;
  contract_id: string;
  reviewer_id: string;
  assigned_by: string;
  status: ApprovalStatus;
  comment: string | null;
  created_at: string;
  decided_at: string | null;
}

export const approvalsActions = {
  get(contractId: string): Promise<Approval | null> {
    return mock(mockApprovals[contractId] ?? null);
  },

  assign(contractId: string, reviewerId: string): Promise<Approval> {
    mockApprovals[contractId] = {
      id: newId("ap"),
      contract_id: contractId,
      reviewer_id: reviewerId,
      assigned_by: mockUser.id,
      status: "pending",
      comment: null,
      created_at: now(),
      decided_at: null,
    };
    return mock(mockApprovals[contractId]);
  },

  decide(contractId: string, status: ApprovalStatus, comment?: string): Promise<Approval> {
    const approval = mockApprovals[contractId];
    if (!approval) return Promise.reject(mockError("No approval assigned", 404));
    Object.assign(approval, { status, comment: comment ?? null, decided_at: now() });
    return mock(approval);
  },

  getMinePendingCount(): Promise<{ count: number }> {
    const count = Object.values(mockApprovals).filter(
      (a) => a.reviewer_id === mockUser.id && a.status === "pending"
    ).length;
    return mock({ count });
  },
};
