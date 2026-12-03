import { mock, removeWhere, mockComments, mockError, mockUser, newId, now } from "./mock-data";

export interface Comment {
  id: string;
  contract_id: string;
  author_id: string;
  text: string;
  clause_id: string | null;
  resolved: boolean;
  created_at: string;
}

export const commentsActions = {
  list(contractId: string): Promise<Comment[]> {
    return mock(mockComments.filter((c) => c.contract_id === contractId));
  },

  create(contractId: string, text: string, clauseId?: string): Promise<Comment> {
    const comment: Comment = {
      id: newId("cm"),
      contract_id: contractId,
      author_id: mockUser.id,
      text,
      clause_id: clauseId ?? null,
      resolved: false,
      created_at: now(),
    };
    mockComments.push(comment);
    return mock(comment);
  },

  resolve(commentId: string): Promise<Comment> {
    const comment = mockComments.find((c) => c.id === commentId);
    if (!comment) return Promise.reject(mockError("Comment not found", 404));
    comment.resolved = true;
    return mock(comment);
  },

  remove(commentId: string): Promise<{ status: string }> {
    removeWhere(mockComments, (c) => c.id === commentId);
    return mock({ status: "deleted" });
  },
};
