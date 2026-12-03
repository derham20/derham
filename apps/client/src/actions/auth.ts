import { mock, mockUser } from "./mock-data";

export interface User {
  id: string;
  email: string;
  full_name: string;
  created_at: string;
  // True when registration auto-joined an existing org via a pending
  // invite — used to skip onboarding's "create your organization" step.
  joined_org?: boolean;
}

export interface RegisterPayload {
  email: string;
  password: string;
  full_name: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export function register(payload: RegisterPayload): Promise<User> {
  mockUser.email = payload.email;
  mockUser.full_name = payload.full_name;
  return mock(mockUser);
}

export function login(payload: LoginPayload): Promise<User> {
  mockUser.email = payload.email;
  return mock(mockUser);
}

export function logout(): Promise<{ status: string }> {
  return mock({ status: "ok" });
}

export function me(): Promise<User> {
  return mock(mockUser);
}

export function updateProfile(fullName: string): Promise<User> {
  mockUser.full_name = fullName;
  return mock(mockUser);
}
