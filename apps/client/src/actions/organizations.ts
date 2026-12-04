import { api } from "./api";

export type OrgRole = "owner" | "legal" | "member";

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
  email: string;
  full_name: string;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: OrgRole;
  /** Email of who sent it; null once that account is deleted. */
  invited_by: string | null;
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
    role: OrgRole = "member"
  ): Promise<{ org_id: string; results: InviteResult[] }> {
    return api.post("/organizations/invites", { emails, role });
  },

  getMembers(): Promise<Member[]> {
    return api.get<Member[]>("/organizations/members");
  },

  changeMemberRole(userId: string, role: OrgRole): Promise<Member> {
    return api.patch<Member>(`/organizations/members/${userId}`, { role });
  },

  removeMember(userId: string): Promise<{ status: string }> {
    return api.delete<{ status: string }>(`/organizations/members/${userId}`);
  },

  getPendingInvites(): Promise<PendingInvite[]> {
    return api.get<PendingInvite[]>("/organizations/invites");
  },

  cancelInvite(inviteId: string): Promise<{ status: string }> {
    return api.delete<{ status: string }>(`/organizations/invites/${inviteId}`);
  },
};
