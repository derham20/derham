import { useEffect, useState } from "react";
import { CircleNotchIcon, GlobeIcon } from "@phosphor-icons/react";
import { useUpdateUserSettings, useUserSettings } from "@/actions/hooks/use-settings";
import { Select, SelectItem } from "@/components/base/select/select";
import { FormSkeleton } from "@/components/base/skeleton/presets";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingsCard } from "../settings-ui";
import { currentLanguage, LANGUAGES, setLanguage, t, type Language } from "@/i18n";
import { setThemeChoice, useTheme, type ThemeChoice } from "@/lib/theme";

export function PreferencesSettings() {
  const { data: userSettings, isLoading } = useUserSettings();
  const updateUserSettings = useUpdateUserSettings();
  // The theme is this device's, applied at once (no save needed).
  const theme = useTheme();
  // Shown: the interface's language (kept on this device), whatever the saved preference says.
  const [language, setLanguageChoice] = useState<string>(currentLanguage());
  const [timezone, setTimezone] = useState("UTC");
  const reset = () => {
    if (!userSettings) return;
    setLanguageChoice(currentLanguage());
    setTimezone(userSettings.timezone);
  };
  useEffect(reset, [userSettings]);
  const dirty = !!userSettings && (language !== currentLanguage() || timezone !== userSettings.timezone);

  return (
    <SettingsCard
      icon={GlobeIcon}
      title={t("settings.preferences.title")}
      description={t("settings.preferences.description")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!dirty || updateUserSettings.isPending) return;
        updateUserSettings.mutate({ language, timezone });
        if (language !== currentLanguage() && language in LANGUAGES) void setLanguage(language as Language);
      }}
      footer={
        <>
          <Button type="button" variant="outline" disabled={!dirty} onClick={reset}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!dirty || updateUserSettings.isPending}>
            {updateUserSettings.isPending && <CircleNotchIcon className="animate-spin" />}
            {t("settings.preferences.save")}
          </Button>
        </>
      }
    >
      {isLoading ? (
        <div className="py-5">
          <FormSkeleton label={t("settings.preferences.loading")} fields={2} />
        </div>
      ) : (
        <>
          <SettingRow label={t("language.label")} description={t("settings.preferences.languageHelp")}>
            <Select aria-label={t("language.label")} selectedKey={language} onSelectionChange={(key) => setLanguageChoice(String(key))}>
              {(Object.keys(LANGUAGES) as Language[]).map((lang) => (
                <SelectItem key={lang} id={lang}>
                  {LANGUAGES[lang].label}
                </SelectItem>
              ))}
            </Select>
          </SettingRow>
          <SettingRow label={t("theme.label")} description={t("theme.help")}>
            <Select
              aria-label={t("theme.label")}
              selectedKey={theme.choice}
              onSelectionChange={(key) => setThemeChoice(String(key) as ThemeChoice)}
            >
              <SelectItem id="system">{t("theme.system")}</SelectItem>
              <SelectItem id="light">{t("theme.light")}</SelectItem>
              <SelectItem id="dark">{t("theme.dark")}</SelectItem>
            </Select>
          </SettingRow>
          <SettingRow label={t("settings.preferences.timezone")} description={t("settings.preferences.timezoneHelp")}>
            <Select aria-label={t("settings.preferences.timezone")} selectedKey={timezone} onSelectionChange={(key) => setTimezone(String(key))}>
              <SelectItem id="Africa/Algiers">{t("settings.preferences.tz.algiers")}</SelectItem>
              <SelectItem id="UTC">UTC</SelectItem>
              <SelectItem id="Europe/Paris">{t("settings.preferences.tz.paris")}</SelectItem>
              <SelectItem id="America/New_York">{t("settings.preferences.tz.newYork")}</SelectItem>
            </Select>
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}
