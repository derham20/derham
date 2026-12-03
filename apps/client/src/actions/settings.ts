import { mock, mockOrgSettings, mockUserSettings } from "./mock-data";

export interface UserSettings {
  language: string;
  timezone: string;
}

export interface OrgSettings {
  default_policy_id: string | null;
  approval_workflow: string;
  retention_days: number;
}

export const settingsActions = {
  getUserSettings(): Promise<UserSettings> {
    return mock(mockUserSettings);
  },

  updateUserSettings(data: Partial<UserSettings>): Promise<UserSettings> {
    Object.assign(mockUserSettings, data);
    return mock(mockUserSettings);
  },

  getOrgSettings(): Promise<OrgSettings> {
    return mock(mockOrgSettings);
  },

  updateOrgSettings(data: Partial<OrgSettings>): Promise<OrgSettings> {
    Object.assign(mockOrgSettings, data);
    return mock(mockOrgSettings);
  },
};
