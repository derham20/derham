import type { ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import {
  BellIcon,
  BuildingsIcon,
  GlobeIcon,
  LockIcon,
  PlugsConnectedIcon,
  PulseIcon,
  UserIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { useHeader } from "@/stores/header";
import { organizationsActions } from "@/actions/organizations";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { Avatar } from "@/components/base/avatar/avatar";
import { SettingsNav, initialsOf, type SettingsSection } from "@/components/settings/settings-ui";
import { ProfileSettings } from "@/components/settings/profile/profile-settings";
import { SecuritySettings } from "@/components/settings/account/security-settings";
import { TwoFactorAuth } from "@/components/settings/account/two-factor-auth";
import { OrganizationSettings } from "@/components/settings/organization/organization-settings";
import { TeamTab } from "@/components/settings/team/team-tab";
import { PreferencesSettings } from "@/components/settings/preferences/preferences-settings";
import { NotificationPreferencesPanel } from "@/components/settings/notifications/notification-preferences-panel";
import { ActivityTab } from "@/components/settings/activity/activity-tab";
import { IntegrationsTab } from "@/components/settings/integrations/integrations-tab";

export const Route = createFileRoute("/(app)/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  component: RouteComponent,
});

const SECTIONS: (SettingsSection & { render: () => ReactNode })[] = [
  { id: "profile", label: "Profile", icon: UserIcon, group: "Account", render: () => <ProfileSettings /> },
  {
    id: "security",
    label: "Password and security",
    icon: LockIcon,
    group: "Account",
    render: () => (
      <>
        <SecuritySettings />
        <TwoFactorAuth />
      </>
    ),
  },
  { id: "organization", label: "Organization", icon: BuildingsIcon, group: "Organization", render: () => <OrganizationSettings /> },
  { id: "team", label: "Team", icon: UsersIcon, group: "Organization", render: () => <TeamTab /> },
  { id: "preferences", label: "Language and region", icon: GlobeIcon, group: "Preferences", render: () => <PreferencesSettings /> },
  { id: "notifications", label: "Notifications", icon: BellIcon, group: "Preferences", render: () => <NotificationPreferencesPanel /> },
  { id: "activity", label: "Activity", icon: PulseIcon, group: "Workspace", render: () => <ActivityTab /> },
  { id: "integrations", label: "Integrations", icon: PlugsConnectedIcon, group: "Workspace", render: () => <IntegrationsTab /> },
];

/** Tabs from before the side menu, so old links still land in the right place. */
const MOVED: Record<string, string> = { account: "security", contracts: "organization" };

function RouteComponent() {
  useHeader("Settings");
  const { tab } = Route.useSearch();
  const wanted = tab ? (MOVED[tab] ?? tab) : undefined;
  const section = SECTIONS.find((s) => s.id === wanted) ?? SECTIONS[0];

  const { data: user } = useQuery(currentUserQueryOptions);
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });

  return (
    // The menu comes first for keyboard and screen-reader order, and sits on the right from lg up.
    <div className="grid items-start gap-4 pb-6 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <SettingsNav
        className="lg:col-start-2 lg:row-start-1"
        sections={SECTIONS}
        active={section.id}
        header={
          <div className="flex items-center gap-3 border-b px-2 pt-1 pb-4">
            <Avatar size="lg" className="size-10 bg-primary/10 text-sm text-orange-700" initials={initialsOf(user?.full_name)} />
            <div className="flex min-w-0 flex-col">
              <span dir="auto" className="truncate text-sm font-semibold">
                {user?.full_name ?? "…"}
              </span>
              <span dir="auto" className="truncate text-xs text-muted-foreground">
                {org?.name ?? user?.email ?? ""}
              </span>
            </div>
          </div>
        }
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={section.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1"
        >
          {section.render()}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
