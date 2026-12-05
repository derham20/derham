import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { useHeader } from "@/stores/header";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { useDashboardInsights } from "@/actions/hooks/use-dashboard-insights";
import { extractErrorMessage } from "@/actions/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { KpiRow, type AttentionTab } from "@/components/dashboard/kpi-row";
import { LastContracts } from "@/components/dashboard/last-contracts";
import { TreatedChart } from "@/components/dashboard/treated-chart";
import { ActivityCard } from "@/components/dashboard/activity-card";
import { RecentChanges } from "@/components/dashboard/recent-changes";
import { t } from "@/i18n";

export const Route = createFileRoute("/(app)/dashboard")({
  component: RouteComponent,
});

function RouteComponent() {
  const { data: user } = useQuery(currentUserQueryOptions);
  const firstName = user?.full_name?.trim().split(/\s+/)[0];
  useHeader(firstName ? t("dashboard.welcomeName", { name: firstName }) : t("dashboard.welcome"));

  const { data: insights, isLoading, error, refetch, isRefetching } = useDashboardInsights();
  const [tab, setTab] = useState<AttentionTab>("all");

  const openTab = (next: AttentionTab) => {
    setTab(next);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById("dashboard-worklist")
      ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{t("dashboard.subtitle")}</p>
        <QuickActions />
      </div>

      {isLoading && <DashboardSkeleton />}

      {error && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-2xl border bg-card p-5 shadow-island sm:flex-row sm:items-center"
        >
          <WarningCircleIcon aria-hidden className="size-6 shrink-0 text-destructive" />
          <div className="flex-1">
            <p className="font-medium">{t("dashboard.loadError")}</p>
            <p className="text-sm text-muted-foreground">{extractErrorMessage(error)}</p>
          </div>
          <Button variant="outline" onClick={() => refetch()} disabled={isRefetching}>
            {isRefetching ? t("common.retrying") : t("common.retry")}
          </Button>
        </div>
      )}

      {insights && (
        <>
          <KpiRow insights={insights} onSelect={openTab} />
          <div className="grid gap-4 lg:grid-cols-2">
            <TreatedChart treatedDates={insights.treatedDates} />
            <ActivityCard closedDates={insights.closedDates} />
          </div>
          <LastContracts insights={insights} tab={tab} onTabChange={setTab} />
        </>
      )}

      {/* Its own query: shown even when the overview fails to load. */}
      <RecentChanges />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label={t("dashboard.loading")} className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[132px] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
