import { api } from "./api";
import { mock, removeWhere, mockError, mockInvites, mockMembers } from "./mock-data";

export type OrgRole = "admin" | "editor" | "viewer";

export interface Organization {
  id: string;
  name: string;
  role: OrgRole;
}

export interface InviteResult {
  email: string;
  status: "invited" | "added" | "already_member" | "already_invited";
}

export interface Member {
  user_id: string;
  role: OrgRole;
  email: string | null;
  full_name: string | null;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: OrgRole;
  invited_by: string;
}

export const organizationsActions = {
  getMyOrg(): Promise<Organization> {
    return api.get<Organization>("/organizations/me");
  },

  createOrg(name: string): Promise<Organization> {
    return api.post<Organization>("/organizations", { name });
  },

  inviteTeam(
    emails: string[],
    role: OrgRole = "editor"
  ): Promise<{ org_id: string; results: InviteResult[] }> {
    return api.post("/organizations/invites", { emails, role });
  },

  // shortcut: members/invites management below is still mocked; issue #13 moves it to the api.
  getMembers(): Promise<Member[]> {
    return mock(mockMembers);
  },

  changeMemberRole(userId: string, role: OrgRole): Promise<Member> {
    const member = mockMembers.find((m) => m.user_id === userId);
    if (!member) return Promise.reject(mockError("Member not found", 404));
    member.role = role;
    return mock(member);
  },

  removeMember(userId: string): Promise<{ status: string }> {
    removeWhere(mockMembers, (m) => m.user_id === userId);
    return mock({ status: "removed" });
  },

  getPendingInvites(): Promise<PendingInvite[]> {
    return mock(mockInvites);
  },

  cancelInvite(inviteId: string): Promise<{ status: string }> {
    removeWhere(mockInvites, (i) => i.id === inviteId);
    return mock({ status: "cancelled" });
  },
};
