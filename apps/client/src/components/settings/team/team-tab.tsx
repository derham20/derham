import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleNotchIcon, EnvelopeIcon, EnvelopeSimpleIcon, UserPlusIcon, UsersIcon, XIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm";
import { Avatar } from "@/components/base/avatar/avatar";
import { Chip } from "@/components/base/badges/chip";
import { Select, SelectItem } from "@/components/base/select/select";
import { AuthField } from "@/components/auth/auth-layout";
import { organizationsActions, type Member, type OrgRole } from "@/actions/organizations";
import { extractErrorMessage } from "@/actions/api";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { parseEmails, summarizeInvites } from "@/lib/invites";
import { SettingsCard, initialsOf } from "../settings-ui";
import { ROLES, ROLE_CHIP, ROLE_LABELS } from "./roles";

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
          <UserPlusIcon />
          Invite members
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite team members</DialogTitle>
          <DialogDescription>
            People with an account join right away. Everyone else joins when they sign up with that email.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addEmail();
            }}
            className="flex items-end gap-2"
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
            <ul className="flex flex-col gap-1.5">
              {emails.map((email) => (
                <li key={email} className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
                  {email}
                  <button
                    type="button"
                    aria-label={`Remove ${email}`}
                    onClick={() => setEmails((prev) => prev.filter((e) => e !== email))}
                    className="rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none"
                  >
                    <XIcon className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-1.5">
            <Label>Role</Label>
            <Select
              aria-label="Role"
              selectedKey={role}
              onSelectionChange={(key) => setRole(String(key) as OrgRole)}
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
          <Button onClick={send} disabled={(emails.length === 0 && !emailInput.trim()) || inviteMutation.isPending}>
            {inviteMutation.isPending && <CircleNotchIcon className="animate-spin" />}
            Send invites
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TeamTab() {
  const queryClient = useQueryClient();
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const { data: me } = useQuery(currentUserQueryOptions);
  const isOwner = org?.role === "owner";

  const {
    data: members,
    isLoading: membersLoading,
    isError: membersError,
    refetch: refetchMembers,
  } = useQuery({ queryKey: ["org", "members"], queryFn: organizationsActions.getMembers });

  // Only owners may list pending invites (the backend answers 403 to everyone else).
  const {
    data: invites,
    isLoading: invitesLoading,
    isError: invitesError,
    refetch: refetchInvites,
  } = useQuery({ queryKey: ["org", "invites"], queryFn: organizationsActions.getPendingInvites, enabled: isOwner });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["org"] });

  const changeRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) =>
      organizationsActions.changeMemberRole(userId, role),
    onSuccess: () => {
      toast.success("Role changed");
      invalidate();
    },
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

  const { confirm, confirmDialog } = useConfirm({
    title: "Remove this member?",
    description: "They lose access to the organization's contracts, policies and chats.",
    destructive: true,
  });
  const askRemove = async (member: Member) => {
    const who = member.full_name || member.email;
    const ok = await confirm({
      title: `Remove ${who}?`,
      description: `${who} loses access to the organization's contracts, policies and chats. You can invite them again later.`,
      confirmLabel: "Remove member",
    });
    if (ok) removeMutation.mutate(member.user_id);
  };

  return (
    <>
      {confirmDialog}
      <SettingsCard
        icon={UsersIcon}
        title={
          <span className="flex items-center gap-2">
            Members
            {members && (
              <Chip color="soft" className="tabular-nums">
                {members.length}
              </Chip>
            )}
          </span>
        }
        description="Owners manage the team and the organization. Legal reviewers and members work on contracts, policies and chats."
        action={isOwner ? <InviteDialog onInvited={invalidate} /> : undefined}
      >
        {membersLoading && (
          <div className="py-5">
            <ListSkeleton label="Loading team members" rows={3} avatar />
          </div>
        )}

        {membersError && (
          <div className="flex items-center justify-between gap-4 py-5 text-sm">
            <span className="text-muted-foreground">Couldn't load the team.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => refetchMembers()}>
              Retry
            </Button>
          </div>
        )}

        {members?.map((member) => {
          const isMe = member.user_id === me?.id;
          const who = member.full_name || member.email;
          return (
            <div key={member.user_id} className="flex items-center gap-3 py-4">
              <Avatar size="lg" className="bg-primary/10 text-sm text-orange-700" initials={initialsOf(who)} />
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex min-w-0 items-center gap-2">
                  <span dir="auto" className="truncate text-sm font-medium">
                    {member.full_name || "Unnamed"}
                  </span>
                  {isMe && <Chip color="soft">You</Chip>}
                </div>
                <span className="truncate text-sm text-muted-foreground">{member.email}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {/* Your own role is changed by another owner (the server refuses it too), so it isn't a menu. */}
                {isOwner && !isMe ? (
                  <Select
                    aria-label={`Role for ${who}`}
                    size="sm"
                    selectedKey={member.role}
                    onSelectionChange={(key) =>
                      changeRoleMutation.mutate({ userId: member.user_id, role: String(key) as OrgRole })
                    }
                    className="w-28"
                  >
                    {ROLES.map((r) => (
                      <SelectItem key={r} id={r}>
                        {ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </Select>
                ) : (
                  <Chip color={ROLE_CHIP[member.role]}>{ROLE_LABELS[member.role]}</Chip>
                )}
                {isOwner && !isMe && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="hover:text-destructive"
                    onClick={() => askRemove(member)}
                    disabled={removeMutation.isPending}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </SettingsCard>

      {isOwner && (
        <SettingsCard
          icon={EnvelopeSimpleIcon}
          title="Pending invites"
          description="People who were invited but haven't created their account yet."
        >
          {invitesLoading && (
            <div className="py-5">
              <ListSkeleton label="Loading pending invites" rows={2} />
            </div>
          )}
          {invitesError && (
            <div className="flex items-center justify-between gap-4 py-5 text-sm">
              <span className="text-muted-foreground">Couldn't load the pending invites.</span>
              <Button type="button" variant="outline" size="sm" onClick={() => refetchInvites()}>
                Retry
              </Button>
            </div>
          )}
          {invites?.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground text-pretty">
              No pending invites. Invite teammates to review contracts with you.
            </p>
          )}
          {invites?.map((invite) => (
            <div key={invite.id} className="flex items-center gap-3 py-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed bg-muted/40">
                <EnvelopeSimpleIcon className="size-4 text-muted-foreground" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{invite.email}</span>
                <span className="truncate text-sm text-muted-foreground">
                  {invite.invited_by ? `Invited by ${invite.invited_by}` : "Invited"}
                </span>
              </div>
              <Chip color={ROLE_CHIP[invite.role]}>{ROLE_LABELS[invite.role]}</Chip>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => cancelInviteMutation.mutate(invite.id)}
                disabled={cancelInviteMutation.isPending}
              >
                Cancel invite
              </Button>
            </div>
          ))}
        </SettingsCard>
      )}
    </>
  );
}
