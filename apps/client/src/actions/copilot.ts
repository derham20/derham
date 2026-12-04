import { api } from "./api";

/** FR-AI-13: an edit the assistant proposed in the chat. Nothing changes until someone who can open the contract
 *  accepts it; the assistant then types it into the live document, saved as a version by whoever accepted. */

export type ProposalKind = "replace" | "insert" | "delete";
export type ProposalStatus = "pending" | "accepted" | "rejected" | "stale" | "undone";

export interface EditProposal {
  id: string;
  contract_id: string;
  contract_name: string | null;
  kind: ProposalKind;
  /** The contract's exact words: what is replaced or deleted, or the passage the new text goes after. */
  target: string;
  new_text: string;
  rationale: string;
  status: ProposalStatus;
  base_version: number;
  /** What was actually written (the user may reword the proposal before accepting). */
  applied_text: string | null;
  applied_version: number | null;
  created_at: string;
}

export const copilotActions = {
  /** `text`: the proposal as the user reworded it; omitted, the assistant's text. */
  accept: (contractId: string, id: string, text?: string) =>
    api.post<EditProposal>(`/contract/${contractId}/proposals/${id}/accept`, text === undefined ? undefined : { text }),
  reject: (contractId: string, id: string) => api.post<EditProposal>(`/contract/${contractId}/proposals/${id}/reject`),
  undo: (contractId: string, id: string) => api.post<EditProposal>(`/contract/${contractId}/proposals/${id}/undo`),
};
