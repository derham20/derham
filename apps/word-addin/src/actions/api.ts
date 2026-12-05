export const BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? "/api" : "http://localhost:8000");

export const WEB_APP_URL = import.meta.env.VITE_WEB_APP_URL ?? "http://localhost:3001";

const TOKEN_STORAGE_KEY = "derham.wordAddin.accessToken";
let memoryToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export function getAuthToken(): string | null {
  if (memoryToken) return memoryToken;
  try {
    const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    memoryToken = stored || null;
    return memoryToken;
  } catch {
    return memoryToken;
  }
}

export function setAuthToken(token: string | null): void {
  memoryToken = token || null;
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors inside restricted iframes; memoryToken remains active.
  }
}

export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  setAuthToken(null);
  for (const listener of unauthorizedListeners) {
    listener();
  }
}

export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function send(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const isForm = body instanceof FormData;
  const headers = authHeaders(body === undefined || isForm ? undefined : { "Content-Type": "application/json" });
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: "include",
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new Error(JSON.stringify({ error: { message: "Can't reach the Derham server", code: 0 } }));
  }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/login")) {
      notifyUnauthorized();
    }
    const data = await res.json().catch(() => null);
    const error = data?.error ?? { message: res.statusText || "Request failed", code: res.status };
    throw new Error(JSON.stringify({ error }));
  }

  return res;
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(method, path, body, signal);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, undefined, signal),
  post: <T>(path: string, body?: unknown, signal?: AbortSignal) => request<T>("POST", path, body, signal),
  patch: <T>(path: string, body?: unknown, signal?: AbortSignal) => request<T>("PATCH", path, body, signal),
  put: <T>(path: string, body?: unknown, signal?: AbortSignal) => request<T>("PUT", path, body, signal),
  delete: <T = void>(path: string, signal?: AbortSignal) => request<T>("DELETE", path, undefined, signal),
};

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

export function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    try {
      const parsed = JSON.parse(error.message) as ApiError;
      if (parsed.error?.message) {
        return parsed.error.message;
      }
    } catch {
      return error.message;
    }
    return error.message;
  }
  return "An unexpected error occurred";
}

export interface VersionConflict {
  currentVersion: number;
  currentContent: string | null;
  currentName: string | null;
  currentCategory: string | null;
}

export function getVersionConflict(error: unknown): VersionConflict | null {
  if (!(error instanceof Error)) return null;
  try {
    const parsed = JSON.parse(error.message) as ApiError;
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
    // Ignore non-structured errors.
  }
  return null;
}

function parseSseFrame<T>(frame: string): T | null {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}

/**
 * Streams Server-Sent Events using fetch() so Authorization: Bearer headers
 * work seamlessly inside restricted iframes (EventSource cannot send headers).
 */
export async function* streamSse<T>(
  method: "GET" | "POST",
  path: string,
  { body, signal }: { body?: unknown; signal?: AbortSignal } = {}
): AsyncGenerator<T> {
  const headers = authHeaders({
    Accept: "text/event-stream",
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
  });

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    if (res.status === 401) {
      notifyUnauthorized();
    }
    const data = await res.json().catch(() => null);
    const error = data?.error ?? { message: res.statusText || "Stream connection failed", code: res.status };
    throw new Error(JSON.stringify({ error }));
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value.replace(/\r\n/g, "\n");
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const parsed = parseSseFrame<T>(buffer.slice(0, sep));
        buffer = buffer.slice(sep + 2);
        if (parsed) yield parsed;
      }
    }
    if (buffer.trim()) {
      const trailing = parseSseFrame<T>(buffer);
      if (trailing) yield trailing;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
