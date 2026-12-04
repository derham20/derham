import { api, BASE_URL } from "./api";

export type OrgRole = "owner" | "legal" | "member";

export interface Organization {
  id: string;
  name: string;
  role: OrgRole;
  /** Path of the org's picture on the API (versioned, so it changes with each picture); null: none. */
  avatar_url: string | null;
}

/** The org picture's full address, for an <img>; undefined when there's none. */
export function orgAvatarSrc(org: Pick<Organization, "avatar_url"> | undefined): string | undefined {
  return org?.avatar_url ? `${BASE_URL}${org.avatar_url}` : undefined;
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

  /** Owners only. PNG, JPEG or WebP, up to 2 MB. */
  setAvatar(file: File): Promise<Organization> {
    const form = new FormData();
    form.set("file", file);
    return api.put<Organization>("/organizations/me/avatar", form);
  },

  removeAvatar(): Promise<Organization> {
    return api.delete<Organization>("/organizations/me/avatar");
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
