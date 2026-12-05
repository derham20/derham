import {
  ArrowsClockwiseIcon,
  HourglassMediumIcon,
  ShieldWarningIcon,
  GaugeIcon,
} from "@phosphor-icons/react";
import { PlainStatCard, type Stat } from "@/components/application/dashboard/stat-cards";
import type { DashboardInsights } from "@/actions/hooks/use-dashboard-insights";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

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
        label: t("dashboard.kpi.attention"),
        value: String(insights.needsAttention.length),
        ...(insights.criticalCount > 0 && {
          delta: t("dashboard.kpi.critical", { count: insights.criticalCount }),
          deltaColor: "rose" as const,
        }),
      },
      tab: "attention",
      description: t("dashboard.kpi.attentionHelp"),
    },
    {
      stat: {
        icon: HourglassMediumIcon,
        label: t("dashboard.kpi.review"),
        value: String(insights.awaitingReview.length),
      },
      tab: "review",
      description: t("dashboard.kpi.reviewHelp"),
    },
    {
      stat: {
        icon: ArrowsClockwiseIcon,
        label: t("dashboard.kpi.processing"),
        value: String(insights.processingIssues.length),
        ...(insights.processingIssues.length > 0 && {
          delta: t("dashboard.kpi.needsRetry"),
          deltaColor: "rose" as const,
        }),
      },
      tab: "processing",
      description: t("dashboard.kpi.processingHelp"),
    },
    {
      stat: {
        icon: GaugeIcon,
        label: t("dashboard.kpi.score"),
        value: avg === null ? t("dashboard.kpi.noScores") : `${Math.round(avg)}/100`,
        ...(scoreBands.low > 0 && {
          delta: t("dashboard.kpi.below50", { count: scoreBands.low }),
          deltaColor: "rose" as const,
        }),
      },
      description:
        avg === null
          ? t("dashboard.kpi.noneAnalysed")
          : t("dashboard.kpi.bands", { high: scoreBands.high, medium: scoreBands.medium, low: scoreBands.low }),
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
            aria-label={t("dashboard.kpi.aria", { label: stat.label, value: stat.value, description })}
            onClick={() => onSelect(tab)}
            className="group rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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
