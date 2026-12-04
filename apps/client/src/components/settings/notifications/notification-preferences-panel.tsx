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
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { SettingsCard, ToggleTile } from "../settings-ui";

const ITEMS: { key: keyof NotificationPreferences; icon: PhosphorIcon; title: string; description: string }[] = [
  {
    key: "contract_updates",
    icon: FileTextIcon,
    title: "Contract updates",
    description: "Mentions, status changes and processing results on your contracts.",
  },
  {
    key: "policy_changes",
    icon: ScalesIcon,
    title: "Policy changes",
    description: "When a policy is created or changed.",
  },
  {
    key: "approval_requests",
    icon: CheckCircleIcon,
    title: "Approval requests",
    description: "Reviewer assignments and approval decisions.",
  },
  {
    key: "weekly_summary",
    icon: CalendarCheckIcon,
    title: "Weekly summary",
    description: "A weekly digest of your contract activity.",
  },
];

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
      </div>
    </SettingsCard>
  );
}
