// Error helpers shared by the mock actions (see mock-data.ts) — there is no
// backend client anymore.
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
