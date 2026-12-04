import { useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useHeader } from "@/stores/header";
import { Tabs, TabContent, useTabs } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/base/select/select";
import { ClipboardTextIcon, CircleNotchIcon, PaletteIcon } from "@phosphor-icons/react";
import { SecuritySettings } from "@/components/settings/account/security-settings";
import { TwoFactorAuth } from "@/components/settings/account/two-factor-auth";
import { TeamTab } from "@/components/settings/team/team-tab";
import { ActivityTab } from "@/components/settings/activity/activity-tab";
import { IntegrationsTab } from "@/components/settings/integrations/integrations-tab";
import { NotificationPreferencesPanel } from "@/components/settings/notifications/notification-preferences-panel";
import {
  useOrgSettings,
  useUpdateOrgSettings,
  useUserSettings,
  useUpdateUserSettings,
} from "@/actions/hooks/use-settings";
import { usePolicies } from "@/actions/hooks/use-policies";
import { PolicyStatus } from "@/actions/policies";
import { organizationsActions } from "@/actions/organizations";
import { currentUserQueryOptions } from "@/routes/(app)/route";

export const Route = createFileRoute("/(app)/settings")({
  component: RouteComponent,
});

const tabs = [
  { id: "account", label: "Account" },
  { id: "notifications", label: "Notifications" },
  { id: "preferences", label: "Preferences" },
  { id: "contracts", label: "Contract Defaults" },
  { id: "team", label: "Team" },
  { id: "activity", label: "Activity" },
  { id: "integrations", label: "Integrations" },
];

function RouteComponent() {
  useHeader("Settings");
  const { activeTab, setActiveTab } = useTabs({ tabs, defaultTab: "account" });

  const { data: currentUser } = useQuery(currentUserQueryOptions);
  const { data: userSettings, isLoading: userSettingsLoading } = useUserSettings();
  const updateUserSettings = useUpdateUserSettings();
  const [language, setLanguage] = useState("en");
  const [timezone, setTimezone] = useState("utc");
  useEffect(() => {
    if (userSettings) {
      setLanguage(userSettings.language);
      setTimezone(userSettings.timezone);
    }
  }, [userSettings]);
  const preferencesDirty =
    !!userSettings &&
    (language !== userSettings.language || timezone !== userSettings.timezone);

  const { data: orgSettings, isLoading: orgSettingsLoading } = useOrgSettings();
  const updateOrgSettings = useUpdateOrgSettings();
  const { data: org } = useQuery({
    queryKey: ["org", "me"],
    queryFn: organizationsActions.getMyOrg,
  });
  const isAdmin = org?.role === "admin";
  const { data: policies } = usePolicies(
    { status: PolicyStatus.ACTIVE, created_by: currentUser?.email },
    { enabled: !!currentUser?.email }
  );
  const [defaultPolicyId, setDefaultPolicyId] = useState("none");
  const [approvalWorkflow, setApprovalWorkflow] = useState("standard");
  const [retentionDays, setRetentionDays] = useState("365");
  useEffect(() => {
    if (orgSettings) {
      setDefaultPolicyId(orgSettings.default_policy_id || "none");
      setApprovalWorkflow(orgSettings.approval_workflow);
      setRetentionDays(String(orgSettings.retention_days));
    }
  }, [orgSettings]);
  const defaultsDirty =
    !!orgSettings &&
    ((defaultPolicyId === "none" ? null : defaultPolicyId) !==
      orgSettings.default_policy_id ||
      approvalWorkflow !== orgSettings.approval_workflow ||
      String(orgSettings.retention_days) !== retentionDays);

  return (
    <>
      <Tabs tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab}>
        <TabContent value="account" activeTab={activeTab}>
          <div className="space-y-6">
            <SecuritySettings />
            <TwoFactorAuth />
          </div>
        </TabContent>

        <TabContent value="notifications" activeTab={activeTab}>
          <div className="space-y-6">
            <NotificationPreferencesPanel />
          </div>
        </TabContent>

        <TabContent value="preferences" activeTab={activeTab}>
          <div className="space-y-6">
            <div className="p-6 border rounded-xl shadow-island bg-card">
              <div className="flex items-center gap-3 mb-6">
                <PaletteIcon className="size-5" />
                <h3 className="text-lg font-semibold">Appearance & Display</h3>
              </div>
              {userSettingsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <CircleNotchIcon className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <Label className="mb-2 block">Language</Label>
                    <Select
                      aria-label="Language"
                      selectedKey={language}
                      onSelectionChange={(key) => setLanguage(String(key))}
                      className="md:min-w-64"
                    >
                      <SelectItem id="en">English</SelectItem>
                      <SelectItem id="es">Spanish</SelectItem>
                      <SelectItem id="fr">French</SelectItem>
                      <SelectItem id="de">German</SelectItem>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-2 block">Timezone</Label>
                    <Select
                      aria-label="Timezone"
                      selectedKey={timezone}
                      onSelectionChange={(key) => setTimezone(String(key))}
                      className="md:min-w-64"
                    >
                      <SelectItem id="utc">UTC</SelectItem>
                      <SelectItem id="est">Eastern Time (ET)</SelectItem>
                      <SelectItem id="pst">Pacific Time (PT)</SelectItem>
                      <SelectItem id="cet">Central European Time</SelectItem>
                    </Select>
                  </div>
                  <div className="flex justify-end pt-4">
                    <Button
                      disabled={!preferencesDirty || updateUserSettings.isPending}
                      onClick={() =>
                        updateUserSettings.mutate({ language, timezone })
                      }
                    >
                      {updateUserSettings.isPending ? "Saving…" : "Save Preferences"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </TabContent>

        <TabContent value="contracts" activeTab={activeTab}>
          <div className="space-y-6">
            <div className="p-6 border rounded-xl shadow-island bg-card">
              <div className="flex items-center gap-3 mb-6">
                <ClipboardTextIcon className="size-5" />
                <h3 className="text-lg font-semibold">Default Settings</h3>
                {!isAdmin && (
                  <span className="text-xs text-muted-foreground ml-auto">
                    Read-only — Admin role required to change
                  </span>
                )}
              </div>
              {orgSettingsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <CircleNotchIcon className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <Label className="mb-2 block">Default Policy</Label>
                    <Select
                      aria-label="Default policy"
                      selectedKey={defaultPolicyId}
                      onSelectionChange={(key) => setDefaultPolicyId(String(key))}
                      isDisabled={!isAdmin}
                      className="md:min-w-64"
                    >
                      <SelectItem id="none">None</SelectItem>
                      {policies?.map((p) => (
                        <SelectItem key={p.id} id={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-2 block">
                      Default Approval Workflow
                    </Label>
                    <Select
                      aria-label="Approval workflow"
                      selectedKey={approvalWorkflow}
                      onSelectionChange={(key) => setApprovalWorkflow(String(key))}
                      isDisabled={!isAdmin}
                      className="md:min-w-64"
                    >
                      <SelectItem id="standard">Standard Review</SelectItem>
                      <SelectItem id="expedited">Expedited</SelectItem>
                      <SelectItem id="detailed">Detailed Review</SelectItem>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-2 block">Retention Period (days)</Label>
                    <Input
                      type="number"
                      min={1}
                      value={retentionDays}
                      disabled={!isAdmin}
                      onChange={(e) => setRetentionDays(e.target.value)}
                    />
                  </div>
                  {isAdmin && (
                    <div className="flex justify-end pt-4">
                      <Button
                        disabled={!defaultsDirty || updateOrgSettings.isPending}
                        onClick={() =>
                          updateOrgSettings.mutate({
                            default_policy_id:
                              defaultPolicyId === "none" ? null : defaultPolicyId,
                            approval_workflow: approvalWorkflow,
                            retention_days: Number(retentionDays),
                          })
                        }
                      >
                        {updateOrgSettings.isPending ? "Saving…" : "Save Defaults"}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </TabContent>

        <TabContent value="team" activeTab={activeTab}>
          <TeamTab />
        </TabContent>

        <TabContent value="activity" activeTab={activeTab}>
          <ActivityTab />
        </TabContent>

        <TabContent value="integrations" activeTab={activeTab}>
          <IntegrationsTab />
        </TabContent>
      </Tabs>
    </>
  );
}
