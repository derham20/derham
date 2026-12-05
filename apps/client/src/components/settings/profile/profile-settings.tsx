import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleNotchIcon, UserIcon } from "@phosphor-icons/react";
import { format, parseISO } from "@/lib/dates";
import { toast } from "sonner";
import { updateProfile } from "@/actions/auth";
import { extractErrorMessage } from "@/actions/api";
import { organizationsActions, orgAvatarSrc } from "@/actions/organizations";
import { Avatar } from "@/components/base/avatar/avatar";
import { Chip } from "@/components/base/badges/chip";
import { FormSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { SettingRow, SettingsCard, initialsOf } from "../settings-ui";
import { ROLE_CHIP, ROLE_LABELS } from "../team/roles";

export function ProfileSettings() {
  const queryClient = useQueryClient();
  const { data: user } = useQuery(currentUserQueryOptions);
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });

  const [fullName, setFullName] = useState("");
  useEffect(() => {
    if (user) setFullName(user.full_name);
  }, [user]);
  const name = fullName.trim();
  const dirty = !!user && name !== user.full_name;

  const mutation = useMutation({
    mutationFn: () => updateProfile(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: currentUserQueryOptions.queryKey });
      toast.success("Profile updated");
    },
    onError: (error) => toast.error(extractErrorMessage(error) || "Couldn't update your profile"),
  });

  return (
    <SettingsCard
      icon={UserIcon}
      title="Profile"
      description="How your teammates see you across Derham."
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && name && !mutation.isPending) mutation.mutate();
      }}
      footer={
        <>
          <Button type="button" variant="outline" disabled={!dirty} onClick={() => user && setFullName(user.full_name)}>
            Cancel
          </Button>
          <Button type="submit" disabled={!dirty || !name || mutation.isPending}>
            {mutation.isPending && <CircleNotchIcon className="animate-spin" />}
            Save changes
          </Button>
        </>
      }
    >
      {!user ? (
        <div className="py-5">
          <FormSkeleton label="Loading your profile" fields={3} />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-4 py-5">
            <Avatar
              size="lg"
              className="size-16 bg-primary/10 text-xl text-orange-700"
              initials={initialsOf(user.full_name)}
            />
            <div className="flex min-w-0 flex-col gap-1">
              <p dir="auto" className="truncate text-base font-semibold">
                {user.full_name}
              </p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {org && <Chip color={ROLE_CHIP[org.role]}>{ROLE_LABELS[org.role]}</Chip>}
                <Chip color="soft">Joined {format(parseISO(user.created_at), "MMM d, yyyy")}</Chip>
              </div>
            </div>
          </div>

          <SettingRow
            label="Full name"
            htmlFor="profile-name"
            description="Shown to your team, and on the invites you send."
          >
            <Input
              id="profile-name"
              dir="auto"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              aria-invalid={dirty && !name}
            />
            {dirty && !name && <p className="text-xs text-destructive">Enter your name.</p>}
          </SettingRow>

          <SettingRow label="Email" htmlFor="profile-email" description="You sign in with it. It can't be changed yet.">
            <Input id="profile-email" type="email" value={user.email} readOnly disabled />
          </SettingRow>

          <SettingRow label="Organization" description="The workspace your contracts and policies belong to.">
            <div className="flex h-9 items-center gap-2">
              {org ? (
                <>
                  <Avatar
                    size="sm"
                    className="bg-primary text-foreground"
                    src={orgAvatarSrc(org)}
                    alt=""
                    initials={initialsOf(org.name).charAt(0)}
                  />
                  <span dir="auto" className="truncate text-sm font-medium">
                    {org.name}
                  </span>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">No organization yet</span>
              )}
            </div>
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}
