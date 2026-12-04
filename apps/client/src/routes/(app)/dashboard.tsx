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
import { UploadSection } from "@/components/dashboard/upload-section";
import { KpiRow, type AttentionTab } from "@/components/dashboard/kpi-row";
import { AttentionTable } from "@/components/dashboard/attention-table";
import { RiskInsights } from "@/components/dashboard/risk-insights";

export const Route = createFileRoute("/(app)/dashboard")({
  component: RouteComponent,
});

function RouteComponent() {
  const { data: user } = useQuery(currentUserQueryOptions);
  const firstName = user?.full_name?.trim().split(/\s+/)[0];
  useHeader(firstName ? `Welcome back, ${firstName}` : "Welcome back");

  const { data: insights, isLoading, error, refetch, isRefetching } = useDashboardInsights();
  const [tab, setTab] = useState<AttentionTab>("attention");

  const openTab = (next: AttentionTab) => {
    setTab(next);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById("dashboard-worklist")
      ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  // A brand-new organisation gets one clear first step instead of a wall of zeros.
  if (insights && insights.total === 0) {
    return (
      <div className="mx-auto max-w-5xl py-6">
        <UploadSection
          title="Upload your first contract"
          description="Derham splits it into clauses, checks it against your policies and flags what needs attention."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <UploadSection />

      {isLoading && <DashboardSkeleton />}

      {error && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-2xl border bg-card p-5 shadow-island sm:flex-row sm:items-center"
        >
          <WarningCircleIcon aria-hidden className="size-6 shrink-0 text-destructive" />
          <div className="flex-1">
            <p className="font-medium">Couldn't load your contract overview</p>
            <p className="text-sm text-muted-foreground">{extractErrorMessage(error)}</p>
          </div>
          <Button variant="outline" onClick={() => refetch()} disabled={isRefetching}>
            {isRefetching ? "Retrying…" : "Retry"}
          </Button>
        </div>
      )}

      {insights && (
        <>
          <KpiRow insights={insights} onSelect={openTab} />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
            <AttentionTable insights={insights} tab={tab} onTabChange={setTab} />
            <RiskInsights insights={insights} />
          </div>
        </>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading contract overview" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton
            key={i}
            className={`h-[132px] rounded-2xl ${i === 0 ? "col-span-2 md:col-span-2 xl:col-span-1" : ""} ${i > 2 ? "md:col-span-2 xl:col-span-1" : ""}`}
          />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}
