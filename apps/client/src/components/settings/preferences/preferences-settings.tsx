import { useEffect, useState } from "react";
import { CircleNotchIcon, GlobeIcon } from "@phosphor-icons/react";
import { useUpdateUserSettings, useUserSettings } from "@/actions/hooks/use-settings";
import { Select, SelectItem } from "@/components/base/select/select";
import { FormSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingsCard } from "../settings-ui";

export function PreferencesSettings() {
  const { data: userSettings, isLoading } = useUserSettings();
  const updateUserSettings = useUpdateUserSettings();
  const [language, setLanguage] = useState("en");
  const [timezone, setTimezone] = useState("UTC");
  const reset = () => {
    if (!userSettings) return;
    setLanguage(userSettings.language);
    setTimezone(userSettings.timezone);
  };
  useEffect(reset, [userSettings]);
  const dirty = !!userSettings && (language !== userSettings.language || timezone !== userSettings.timezone);

  return (
    <SettingsCard
      icon={GlobeIcon}
      title="Language and region"
      description="How dates and times read for you."
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !updateUserSettings.isPending) updateUserSettings.mutate({ language, timezone });
      }}
      footer={
        <>
          <Button type="button" variant="outline" disabled={!dirty} onClick={reset}>
            Cancel
          </Button>
          <Button type="submit" disabled={!dirty || updateUserSettings.isPending}>
            {updateUserSettings.isPending && <CircleNotchIcon className="animate-spin" />}
            Save preferences
          </Button>
        </>
      }
    >
      {isLoading ? (
        <div className="py-5">
          <FormSkeleton label="Loading preferences" fields={2} />
        </div>
      ) : (
        <>
          <SettingRow label="Language" description="The language of the interface.">
            <Select aria-label="Language" selectedKey={language} onSelectionChange={(key) => setLanguage(String(key))}>
              <SelectItem id="en">English</SelectItem>
              <SelectItem id="es">Spanish</SelectItem>
              <SelectItem id="fr">French</SelectItem>
              <SelectItem id="de">German</SelectItem>
            </Select>
          </SettingRow>
          <SettingRow label="Time zone" description="Used for due dates, activity and timestamps.">
            <Select aria-label="Time zone" selectedKey={timezone} onSelectionChange={(key) => setTimezone(String(key))}>
              <SelectItem id="Africa/Algiers">Algiers (UTC+1)</SelectItem>
              <SelectItem id="UTC">UTC</SelectItem>
              <SelectItem id="Europe/Paris">Paris (Central European Time)</SelectItem>
              <SelectItem id="America/New_York">New York (Eastern Time)</SelectItem>
            </Select>
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}
