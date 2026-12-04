import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleNotchIcon, EnvelopeIcon, UserPlusIcon, UsersIcon, XIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectItem } from "@/components/base/select/select";
import { AuthField } from "@/components/auth/auth-layout";
import { organizationsActions, type OrgRole } from "@/actions/organizations";
import { extractErrorMessage } from "@/actions/api";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { parseEmails, summarizeInvites } from "@/lib/invites";
import { OrgAvatar } from "./org-avatar";

const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  legal: "Legal",
  member: "Member",
};
const ROLES = Object.keys(ROLE_LABELS) as OrgRole[];

function InviteDialog({ onInvited }: { onInvited: () => void }) {
  const [open, setOpen] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emails, setEmails] = useState<string[]>([]);
  const [role, setRole] = useState<OrgRole>("member");
  const [inputError, setInputError] = useState<string | null>(null);

  const inviteMutation = useMutation({
    mutationFn: (list: string[]) => organizationsActions.inviteTeam(list, role),
    onSuccess: (data) => {
      const { done, skipped } = summarizeInvites(data.results);
      if (done) toast.success(done);
      if (skipped) toast.warning(skipped);
      setEmails([]);
      setEmailInput("");
      setOpen(false);
      onInvited();
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  /** Moves what's typed into the list; returns the emails it added, or null when some of it isn't an email. */
  const addEmail = (): string[] | null => {
    const { valid, invalid } = parseEmails(emailInput, emails);
    setEmails((prev) => [...prev, ...valid]);
    setEmailInput(invalid.join(", "));
    setInputError(invalid.length ? `Not an email: ${invalid.join(", ")}` : null);
    return invalid.length ? null : valid;
  };

  // An email typed but not yet added is sent too, instead of being silently dropped.
  const send = () => {
    const pending = addEmail();
    if (pending === null) return;
    const list = [...emails, ...pending];
    if (list.length > 0) inviteMutation.mutate(list);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <UserPlusIcon className="size-4 mr-1.5" />
          Invite Member
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite team members</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addEmail();
            }}
            className="flex gap-2 items-end"
          >
            <div className="flex-1">
              <AuthField
                id="invite_email"
                label="Email"
                icon={EnvelopeIcon}
                type="text"
                inputMode="email"
                placeholder="teammate@company.com, another@company.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                aria-invalid={!!inputError}
              />
            </div>
            <Button type="submit" variant="outline">
              Add
            </Button>
          </form>
          {inputError && (
            <p role="alert" className="-mt-2 text-sm text-destructive">
              {inputError}
            </p>
          )}

          {emails.length > 0 && (
            <ul className="space-y-1.5">
              {emails.map((email) => (
                <li
                  key={email}
                  className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm"
                >
                  {email}
                  <button
                    type="button"
                    onClick={() => setEmails((prev) => prev.filter((e) => e !== email))}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div>
            <Label className="mb-2 block">Role</Label>
            <Select
              aria-label="Role"
              selectedKey={role}
              onSelectionChange={(key) => {
                const v = String(key);
                setRole(v as OrgRole);
              }}
              className="w-full"
            >
              {ROLES.map((r) => (
                <SelectItem key={r} id={r}>
                  {ROLE_LABELS[r]}
                </SelectItem>
              ))}
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button
            onClick={send}
            disabled={(emails.length === 0 && !emailInput.trim()) || inviteMutation.isPending}
          >
            {inviteMutation.isPending && <CircleNotchIcon className="size-4 mr-1.5 animate-spin" />}
            Send invites
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TeamTab() {
  const queryClient = useQueryClient();

  const { data: org } = useQuery({
    queryKey: ["org", "me"],
    queryFn: organizationsActions.getMyOrg,
  });

  const { data: me } = useQuery(currentUserQueryOptions);

  const {
    data: members,
    isLoading: membersLoading,
    isError: membersError,
    refetch: refetchMembers,
  } = useQuery({
    queryKey: ["org", "members"],
    queryFn: organizationsActions.getMembers,
  });

  const isOwner = org?.role === "owner";

  // Only owners may list pending invites (the backend answers 403 to everyone else).
  const { data: invites, isLoading: invitesLoading } = useQuery({
    queryKey: ["org", "invites"],
    queryFn: organizationsActions.getPendingInvites,
    enabled: isOwner,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["org"] });
  };

  const changeRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) =>
      organizationsActions.changeMemberRole(userId, role),
    onSuccess: invalidate,
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => organizationsActions.removeMember(userId),
    onSuccess: () => {
      toast.success("Member removed");
      invalidate();
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const cancelInviteMutation = useMutation({
    mutationFn: (inviteId: string) => organizationsActions.cancelInvite(inviteId),
    onSuccess: () => {
      toast.success("Invite cancelled");
      invalidate();
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  return (
    <div className="space-y-6">
      <div className="p-6 border rounded-xl shadow-island bg-card">
        <div className="flex items-center justify-between mb-6">
          {org ? (
            <OrgAvatar org={org} canEdit={isOwner} />
          ) : (
            <div className="flex items-center gap-3">
              <UsersIcon className="size-5" />
              <h3 className="text-lg font-semibold">Team Members</h3>
            </div>
          )}
          {isOwner && <InviteDialog onInvited={invalidate} />}
        </div>

        <div className="space-y-3">
          {membersLoading && <ListSkeleton label="Loading team members" rows={3} />}

          {membersError && (
            <div className="flex items-center justify-between p-4 border rounded-lg text-sm">
              <span className="text-muted-foreground">Couldn't load the team.</span>
              <Button variant="outline" size="sm" onClick={() => refetchMembers()}>
                Retry
              </Button>
            </div>
          )}

          {members?.map((member) => (
            <div
              key={member.user_id}
              className="flex items-center justify-between p-4 border rounded-lg"
            >
              <div>
                <div className="font-medium">{member.full_name || "Unknown"}</div>
                <p className="text-sm text-muted-foreground">{member.email}</p>
              </div>
              <div className="flex items-center gap-3">
                {isOwner ? (
                  <Select
                    aria-label={`Role for ${member.full_name || member.email}`}
                    size="sm"
                    selectedKey={member.role}
                    onSelectionChange={(key) => {
                      const v = String(key);
                      changeRoleMutation.mutate({ userId: member.user_id, role: v as OrgRole });
                    }}
                    className="w-28"
                  >
                    {ROLES.map((r) => (
                      <SelectItem key={r} id={r}>
                        {ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </Select>
                ) : (
                  <span className="text-sm px-3 py-1 rounded-full bg-primary/10 text-orange-700">
                    {ROLE_LABELS[member.role]}
                  </span>
                )}
                {isOwner && member.user_id !== me?.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => removeMutation.mutate(member.user_id)}
                    disabled={removeMutation.isPending}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {isOwner && !invitesLoading && invites && invites.length > 0 && (
        <div className="p-6 border rounded-xl shadow-island bg-card">
          <h3 className="text-lg font-semibold mb-4">Pending Invites</h3>
          <div className="space-y-3">
            {invites.map((invite) => (
              <div
                key={invite.id}
                className="flex items-center justify-between p-4 border rounded-lg"
              >
                <div>
                  <div className="font-medium">{invite.email}</div>
                  <p className="text-sm text-muted-foreground">Invited</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm px-3 py-1 rounded-full bg-muted text-muted-foreground">
                    {ROLE_LABELS[invite.role]}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => cancelInviteMutation.mutate(invite.id)}
                    disabled={cancelInviteMutation.isPending}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
