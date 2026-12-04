import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellIcon,
  CalendarCheckIcon,
  CheckCircleIcon,
  FileTextIcon,
  ScalesIcon,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/actions/api";
import { notificationsActions, type NotificationPreferences } from "@/actions/notifications";
import { Chip } from "@/components/base/badges/chip";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { SettingsCard, ToggleTile } from "../settings-ui";

const ITEMS: { key: keyof NotificationPreferences; icon: PhosphorIcon; title: string; description: string }[] = [
  {
    key: "contract_updates",
    icon: FileTextIcon,
    title: "Contract updates",
    description: "When a contract you sent for reading or a compliance check is done, or stops.",
  },
  {
    key: "policy_changes",
    icon: ScalesIcon,
    title: "Policy changes",
    description: "When a teammate publishes a policy, and when your policy discovery is done.",
  },
  {
    key: "approval_requests",
    icon: CheckCircleIcon,
    title: "Approval requests",
    description: "Contracts sent for your review, and decisions on the contracts you uploaded.",
  },
];
// Team changes that affect you (added, removed, a new role) are always sent: they change what you can open.

const KEY = ["notifications", "preferences"];

export function NotificationPreferencesPanel() {
  const queryClient = useQueryClient();
  const { data: prefs, isLoading, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: notificationsActions.getPreferences,
  });

  const updateMutation = useMutation({
    mutationFn: (patch: Partial<NotificationPreferences>) => notificationsActions.updatePreferences(patch),
    // The switch moves at once; a failure puts it back.
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: KEY });
      const before = queryClient.getQueryData<NotificationPreferences>(KEY);
      if (before) queryClient.setQueryData(KEY, { ...before, ...patch });
      return { before };
    },
    onError: (err, _, context) => {
      queryClient.setQueryData(KEY, context?.before);
      toast.error(extractErrorMessage(err) || "Couldn't change the notification");
    },
    onSuccess: (updated) => queryClient.setQueryData(KEY, updated),
  });

  return (
    <SettingsCard icon={BellIcon} title="Notifications" description="Choose what Derham tells you about.">
      <div className="flex flex-col gap-3 py-5">
        {isLoading && <ListSkeleton label="Loading notification preferences" rows={4} />}
        {isError && (
          <div className="flex items-center justify-between gap-4 text-sm">
            <span className="text-muted-foreground">Couldn't load your notification preferences.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        )}
        {prefs &&
          ITEMS.map((item) => (
            <ToggleTile
              key={item.key}
              id={`notify-${item.key}`}
              icon={item.icon}
              title={item.title}
              description={item.description}
              checked={prefs[item.key]}
              onCheckedChange={(checked) => updateMutation.mutate({ [item.key]: checked })}
            />
          ))}
        {prefs && (
          <ToggleTile
            id="notify-weekly_summary"
            icon={CalendarCheckIcon}
            title="Weekly summary"
            description="A weekly digest of your contract activity."
            checked={false}
            disabled
            disabledReason="Weekly summaries aren't sent yet."
            badge={<Chip color="soft">Not available yet</Chip>}
          />
        )}
      </div>
    </SettingsCard>
  );
}
