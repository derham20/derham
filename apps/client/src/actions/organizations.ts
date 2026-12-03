import { mock, removeWhere, mockError, mockInvites, mockMembers, mockOrg, mockUser, newId } from "./mock-data";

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
    return mock(mockOrg);
  },

  createOrg(name: string): Promise<Organization> {
    mockOrg.name = name;
    return mock(mockOrg);
  },

  inviteTeam(
    emails: string[],
    role: OrgRole = "editor"
  ): Promise<{ org_id: string; results: InviteResult[] }> {
    for (const email of emails) {
      mockInvites.push({ id: newId("inv"), email, role, invited_by: mockUser.id });
    }
    return mock({
      org_id: mockOrg.id,
      results: emails.map((email) => ({ email, status: "invited" as const })),
    });
  },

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
