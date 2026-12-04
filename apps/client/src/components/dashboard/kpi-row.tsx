import {
  ArrowsClockwiseIcon,
  HourglassMediumIcon,
  ShieldWarningIcon,
  GaugeIcon,
} from "@phosphor-icons/react";
import { PlainStatCard, type Stat } from "@/components/application/dashboard/stat-cards";
import type { DashboardInsights } from "@/actions/hooks/use-dashboard-insights";
import { cn } from "@/lib/utils";

export type AttentionTab = "all" | "attention" | "review" | "processing";

interface Kpi {
  stat: Stat;
  /** Table tab this KPI opens; informational KPIs have none. */
  tab?: AttentionTab;
  description: string;
}

// Base card: BoardUI's plain stat card, re-skinned as a Derham island.
const island = "h-full bg-card border shadow-island";

export function KpiRow({
  insights,
  onSelect,
}: {
  insights: DashboardInsights;
  onSelect: (tab: AttentionTab) => void;
}) {
  const { avgComplianceScore: avg, scoreBands } = insights;

  // Ordered by importance, left to right: act now → waiting → broken → health.
  const kpis: Kpi[] = [
    {
      stat: {
        icon: ShieldWarningIcon,
        label: "Needs attention",
        value: String(insights.needsAttention.length),
        ...(insights.criticalCount > 0 && {
          delta: `${insights.criticalCount} critical`,
          deltaColor: "rose" as const,
        }),
      },
      tab: "attention",
      description: "Open contracts with at least one critical or high finding",
    },
    {
      stat: {
        icon: HourglassMediumIcon,
        label: "Awaiting review",
        value: String(insights.awaitingReview.length),
      },
      tab: "review",
      description: "Contracts under review, waiting for a decision",
    },
    {
      stat: {
        icon: ArrowsClockwiseIcon,
        label: "Processing issues",
        value: String(insights.processingIssues.length),
        ...(insights.processingIssues.length > 0 && {
          delta: "Needs retry",
          deltaColor: "rose" as const,
        }),
      },
      tab: "processing",
      description: "Analysis failed, or is out of date after an edit",
    },
    {
      stat: {
        icon: GaugeIcon,
        label: "Avg compliance score",
        value: avg === null ? "No scores yet" : `${Math.round(avg)}/100`,
        ...(scoreBands.low > 0 && {
          delta: `${scoreBands.low} below 50`,
          deltaColor: "rose" as const,
        }),
      },
      description:
        avg === null
          ? "No analysed contracts yet"
          : `${scoreBands.high} above 80, ${scoreBands.medium} between 50 and 80, ${scoreBands.low} below 50`,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {kpis.map(({ stat, tab, description }) =>
        tab ? (
          <button
            key={stat.label}
            type="button"
            title={description}
            aria-label={`${stat.label}: ${stat.value}. ${description}. Show in table.`}
            onClick={() => onSelect(tab)}
            className="group rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <PlainStatCard
              stat={stat}
              className={cn(island, "transition-colors group-hover:border-primary/50")}
            />
          </button>
        ) : (
          <div key={stat.label} title={description}>
            <PlainStatCard stat={stat} className={island} />
          </div>
        ),
      )}
    </div>
  );
}
