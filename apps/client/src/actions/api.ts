// HTTP client for apps/server, plus error helpers shared with the mock
// actions (mock-data.ts). Domains move off mocks one by one.
export const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

// The backend already answers errors as { error: { message, code, extra_details? } }
// (FR-UI-06), the same shape mockError throws, so extractErrorMessage and
// getVersionConflict work for real and mocked calls alike.
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: "include",
      headers: body === undefined || isForm ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new Error(JSON.stringify({ error: { message: "Can't reach the server", code: 0 } }));
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const error = data?.error ?? { message: res.statusText || "Request failed", code: res.status };
    throw new Error(JSON.stringify({ error }));
  }
  return res;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  delete: <T = void>(path: string) => request<T>("DELETE", path),
  blob: async (path: string) => (await send("GET", path)).blob(),
};

/** `?a=1&b=2` from the defined values only; "" when there are none. */
export function query(params?: object): string {
  const entries = Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : "";
}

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
