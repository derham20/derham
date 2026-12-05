import { api, setAuthToken } from "./api";

export interface User {
  id: string;
  email: string;
  full_name: string;
  created_at: string;
  joined_org?: boolean;
  org_id?: string | null;
  access_token?: string | null;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export async function login(payload: LoginPayload): Promise<User> {
  const user = await api.post<User>("/auth/login", payload);
  if (user.access_token) {
    setAuthToken(user.access_token);
  }
  return user;
}

export async function logout(): Promise<void> {
  try {
    await api.post<{ status: string }>("/auth/logout");
  } finally {
    setAuthToken(null);
  }
}

export function me(): Promise<User> {
  return api.get<User>("/auth/me");
}
