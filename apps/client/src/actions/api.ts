// HTTP client for apps/server, plus error helpers shared with the mock
// actions (mock-data.ts). Domains move off mocks one by one.
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

// Throws the same JSON shape as mockError, so extractErrorMessage and
// getVersionConflict work for real and mocked calls alike.
// shortcut: no refresh-on-401 yet, add it once the backend has auth.
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // FastAPI: {detail: "msg"} for HTTPException, {detail: [{msg}]} for 422.
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((d: { msg: string }) => d.msg).join("; ")
          : res.statusText || "Request failed";
    throw new Error(
      JSON.stringify({ error: { message, code: res.status, extra_details: data?.extra_details } })
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  delete: <T = void>(path: string) => request<T>("DELETE", path),
};

export interface ApiError {
  error: {
    message: string;
    code: number;
    extra_details?: Record<string, unknown>;
  };
}

// Helper function to extract error message from Error object
export function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    try {
      const parsed = JSON.parse(error.message);
      if (parsed.error?.message) {
        return parsed.error.message;
      }
    } catch {
      // If parsing fails, return the original message
      return error.message;
    }
    return error.message;
  }
  return "An unexpected error occurred";
}

// A stale-version save (see backend's ContractVersionConflict) needs its
// own UI — a reload prompt, not a generic error toast — so callers need
// to tell it apart from every other kind of failure.
export interface VersionConflict {
  currentVersion: number;
  // #81: the actual conflicting state, not just the version number — lets
  // the conflict-resolution dialog diff against real content instead of
  // forcing a bare reload that discards the caller's unsaved draft.
  currentContent: string | null;
  currentName: string | null;
  currentCategory: string | null;
}

export function getVersionConflict(error: unknown): VersionConflict | null {
  if (!(error instanceof Error)) return null;
  try {
    const parsed: ApiError = JSON.parse(error.message);
    const details = parsed.error?.extra_details;
    if (parsed.error?.code === 409 && details && "current_version" in details) {
      return {
        currentVersion: details.current_version as number,
        currentContent: (details.current_content as string) ?? null,
        currentName: (details.current_name as string) ?? null,
        currentCategory: (details.current_category as string) ?? null,
      };
    }
  } catch {
    // Not a structured API error — can't be a version conflict.
  }
  return null;
}
