import { useQuery, type QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { currentUserQueryOptions } from "@/routes/(app)/route";

/** Whether this browser holds a live session, for public pages (the landing). The session is an httpOnly cookie,
 * so the only way to know is to ask /auth/me; it shares the app shell's cache, so it costs one call at most. */
export function useSignedIn(): boolean {
  const { data } = useQuery(currentUserQueryOptions);
  return !!data;
}

/** beforeLoad for /login and /register: someone already signed in goes on to the app instead of seeing the form
 * (which would make it look as if they had been signed out). */
export async function redirectIfSignedIn(queryClient: QueryClient, to?: string): Promise<void> {
  try {
    await queryClient.ensureQueryData(currentUserQueryOptions);
  } catch {
    return; // not signed in: show the page
  }
  // Only a path on this site (the ?redirect= a login link carries), never another origin.
  const safe = to && to.startsWith("/") && !to.startsWith("//") ? to : "/dashboard";
  throw redirect({ href: safe });
}
