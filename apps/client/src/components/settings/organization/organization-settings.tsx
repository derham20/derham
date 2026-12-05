import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, BuildingsIcon, CircleNotchIcon, ClipboardTextIcon } from "@phosphor-icons/react";
import { organizationsActions } from "@/actions/organizations";
import { useOrgSettings, useUpdateOrgSettings } from "@/actions/hooks/use-settings";
import { usePolicies } from "@/actions/hooks/use-policies";
import { PolicyStatus } from "@/actions/policies";
import { Chip } from "@/components/base/badges/chip";
import { Select, SelectItem } from "@/components/base/select/select";
import { FormSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { SettingRow, SettingsCard } from "../settings-ui";
import { OrgAvatar } from "../team/org-avatar";
import { ROLE_CHIP, ROLE_LABELS } from "../team/roles";

export function OrganizationSettings() {
  return (
    <>
      <OrganizationCard />
      <ContractDefaultsCard />
    </>
  );
}

function OrganizationCard() {
  const { data: org, isLoading, isError, refetch } = useQuery({
    queryKey: ["org", "me"],
    queryFn: organizationsActions.getMyOrg,
  });
  const { data: members } = useQuery({ queryKey: ["org", "members"], queryFn: organizationsActions.getMembers });
  const isOwner = org?.role === "owner";

  return (
    <SettingsCard icon={BuildingsIcon} title="Organization" description="The shared workspace for your team's contracts and policies.">
      {isLoading ? (
        <div className="py-5">
          <FormSkeleton label="Loading your organization" fields={3} />
        </div>
      ) : isError || !org ? (
        <div className="flex items-center justify-between gap-4 py-5 text-sm">
          <span className="text-muted-foreground">Couldn't load your organization.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <>
          <SettingRow label="Picture" description="Shown beside the organization's name.">
            <OrgAvatar org={org} canEdit={isOwner} />
          </SettingRow>
          <SettingRow label="Name" description="Set when the organization was created.">
            <p dir="auto" className="flex h-9 items-center text-sm font-medium">
              {org.name}
            </p>
          </SettingRow>
          <SettingRow label="Your role" description="Owners manage the team and the organization.">
            <div className="flex h-9 items-center">
              <Chip color={ROLE_CHIP[org.role]}>{ROLE_LABELS[org.role]}</Chip>
            </div>
          </SettingRow>
          <SettingRow label="Members" description="Everyone who can open this workspace.">
            <div className="flex h-9 items-center gap-3">
              <span className="text-sm font-medium tabular-nums">
                {members ? `${members.length} ${members.length === 1 ? "person" : "people"}` : "…"}
              </span>
              <Button asChild variant="ghost" size="sm" className="group">
                <Link to="/settings" search={{ tab: "team" }}>
                  Manage team
                  <ArrowRightIcon className="rtl:-scale-x-100 transition-transform duration-300 group-hover:translate-x-1" />
                </Link>
              </Button>
            </div>
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}

function ContractDefaultsCard() {
  const { data: currentUser } = useQuery(currentUserQueryOptions);
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const isOwner = org?.role === "owner";
  const { data: orgSettings, isLoading } = useOrgSettings();
  const updateOrgSettings = useUpdateOrgSettings();
  const { data: policies } = usePolicies(
    { status: PolicyStatus.ACTIVE, created_by: currentUser?.email },
    { enabled: !!currentUser?.email },
  );

  const [defaultPolicyId, setDefaultPolicyId] = useState("none");
  const [approvalWorkflow, setApprovalWorkflow] = useState("standard");
  const [retentionDays, setRetentionDays] = useState("365");
  const reset = () => {
    if (!orgSettings) return;
    setDefaultPolicyId(orgSettings.default_policy_id || "none");
    setApprovalWorkflow(orgSettings.approval_workflow);
    setRetentionDays(String(orgSettings.retention_days));
  };
  useEffect(reset, [orgSettings]);

  const days = Number(retentionDays);
  const daysInvalid = !Number.isInteger(days) || days < 1;
  const dirty =
    !!orgSettings &&
    ((defaultPolicyId === "none" ? null : defaultPolicyId) !== orgSettings.default_policy_id ||
      approvalWorkflow !== orgSettings.approval_workflow ||
      String(orgSettings.retention_days) !== retentionDays);
  const readOnly = "Only owners can change these.";

  return (
    <SettingsCard
      icon={ClipboardTextIcon}
      title="Contract defaults"
      description="Applied to every new contract in the organization."
      action={!isOwner && org ? <Chip color="soft">Owner only</Chip> : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        if (!isOwner || !dirty || daysInvalid || updateOrgSettings.isPending) return;
        updateOrgSettings.mutate({
          default_policy_id: defaultPolicyId === "none" ? null : defaultPolicyId,
          approval_workflow: approvalWorkflow,
          retention_days: days,
        });
      }}
      footer={
        isOwner ? (
          <>
            <Button type="button" variant="outline" disabled={!dirty} onClick={reset}>
              Cancel
            </Button>
            <Button type="submit" disabled={!dirty || daysInvalid || updateOrgSettings.isPending}>
              {updateOrgSettings.isPending && <CircleNotchIcon className="animate-spin" />}
              Save defaults
            </Button>
          </>
        ) : undefined
      }
    >
      {isLoading ? (
        <div className="py-5">
          <FormSkeleton label="Loading contract defaults" fields={3} />
        </div>
      ) : (
        <>
          <SettingRow
            label="Default policy"
            description={isOwner ? "New contracts are checked against it." : readOnly}
          >
            <Select
              aria-label="Default policy"
              selectedKey={defaultPolicyId}
              onSelectionChange={(key) => setDefaultPolicyId(String(key))}
              isDisabled={!isOwner}
            >
              <SelectItem id="none">None</SelectItem>
              {policies?.map((p) => (
                <SelectItem key={p.id} id={p.id} textValue={p.name}>
                  {p.name}
                </SelectItem>
              ))}
            </Select>
          </SettingRow>
          <SettingRow
            label="Approval workflow"
            description={isOwner ? "How much review a contract gets before approval." : readOnly}
          >
            <Select
              aria-label="Approval workflow"
              selectedKey={approvalWorkflow}
              onSelectionChange={(key) => setApprovalWorkflow(String(key))}
              isDisabled={!isOwner}
            >
              <SelectItem id="standard">Standard review</SelectItem>
              <SelectItem id="expedited">Expedited</SelectItem>
              <SelectItem id="detailed">Detailed review</SelectItem>
            </Select>
          </SettingRow>
          <SettingRow
            label="Retention period"
            htmlFor="retention-days"
            description={isOwner ? "How long activity history is kept." : readOnly}
          >
            <div className="flex items-center gap-3">
              <Input
                id="retention-days"
                type="number"
                inputMode="numeric"
                min={1}
                value={retentionDays}
                disabled={!isOwner}
                onChange={(e) => setRetentionDays(e.target.value)}
                aria-invalid={daysInvalid}
                aria-describedby={daysInvalid ? "retention-days-error" : undefined}
                className="w-32 tabular-nums"
              />
              <span className="text-sm text-muted-foreground">days</span>
            </div>
            {daysInvalid && (
              <p id="retention-days-error" className="text-xs text-destructive">
                Enter a whole number of days, 1 or more.
              </p>
            )}
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}
