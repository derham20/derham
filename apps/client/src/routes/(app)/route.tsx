import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Navigation } from "@/components/layout/navigation";
import { Header } from "@/components/layout/Header";
import { me } from "@/actions/auth";
import { useNotificationStream } from "@/actions/hooks/use-notification-stream";

export const currentUserQueryOptions = queryOptions({
  queryKey: ["auth", "me"],
  queryFn: me,
  staleTime: 60_000,
  retry: false,
});

export const Route = createFileRoute("/(app)")({
  beforeLoad: async ({ context, location }) => {
    let user;
    try {
      user = await context.queryClient.ensureQueryData(currentUserQueryOptions);
    } catch {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    // Every app page is org-scoped; without an org the backend answers 403.
    if (!user.org_id) throw redirect({ to: "/onboarding" });
  },
  component: RouteComponent,
});

function RouteComponent() {
  // Live notifications for as long as someone is signed in (closed on logout, when this layout unmounts).
  const { data: user } = useQuery(currentUserQueryOptions);
  useNotificationStream(!!user);

  return (
    <div className="grid grid-cols-[auto_1fr] p-6 gap-6 h-screen overflow-hidden max-w-[1600px] mx-auto">
      <Navigation />
      <div className="overflow-y-auto relative pe-3">
        <Header />
        <Outlet />
      </div>
    </div>
  );
}
