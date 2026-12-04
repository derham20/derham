import { DeviceMobileIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { Chip } from "@/components/base/badges/chip";
import { SettingsCard, ToggleTile } from "../settings-ui";

// No backend for 2FA yet: the switch is disabled and says why, never a dead control (FR-UI-05).
export function TwoFactorAuth() {
  return (
    <SettingsCard
      icon={ShieldCheckIcon}
      title="Two-factor authentication"
      description="A second step when you sign in, so a leaked password isn't enough."
    >
      <div className="py-5">
        <ToggleTile
          id="two-factor-app"
          icon={DeviceMobileIcon}
          title="Authenticator app"
          description="A code from an app such as Google Authenticator or 1Password each time you sign in."
          checked={false}
          disabled
          disabledReason="Two-factor authentication isn't available yet."
          badge={<Chip color="soft">Not available yet</Chip>}
        />
      </div>
    </SettingsCard>
  );
}
