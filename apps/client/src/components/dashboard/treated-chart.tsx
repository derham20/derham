import { useMemo, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import {
  addMonths,
  addWeeks,
  addYears,
  format,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "@/lib/dates";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Chip } from "@/components/base/badges/chip";

// Rebuilt from BoardUI's "Earned so far" card (a Pro component) with free parts:
// Recharts + BoardUI's segmented control, in Derham tokens.

type Period = "weekly" | "monthly" | "yearly";

const PERIODS: Record<
  Period,
  { label: string; buckets: number; start: (d: Date) => Date; step: (d: Date, n: number) => Date; tick: string; full: string; unit: string }
> = {
  weekly: { label: "Weekly", buckets: 12, start: (d) => startOfWeek(d, { weekStartsOn: 1 }), step: addWeeks, tick: "MMM d", full: "'Week of' MMM d, yyyy", unit: "12 weeks" },
  monthly: { label: "Monthly", buckets: 12, start: startOfMonth, step: addMonths, tick: "MMM", full: "MMMM yyyy", unit: "12 months" },
  yearly: { label: "Yearly", buckets: 5, start: startOfYear, step: addYears, tick: "yyyy", full: "yyyy", unit: "5 years" },
};

function bucketize(dates: Date[], period: Period, now = new Date()) {
  const p = PERIODS[period];
  const first = p.step(p.start(now), -(p.buckets - 1));
  // Two windows: the one shown, and the one before it for the trend chip.
  const prevFirst = p.step(first, -p.buckets);
  const bars = Array.from({ length: p.buckets }, (_, i) => ({ start: p.step(first, i), count: 0 }));
  let previous = 0;
  for (const d of dates) {
    if (d >= first) {
      let i = bars.length - 1;
      while (i > 0 && d < bars[i].start) i--;
      bars[i].count++;
    } else if (d >= prevFirst) {
      previous++;
    }
  }
  const total = bars.reduce((a, b) => a + b.count, 0);
  return {
    bars: bars.map((b) => ({ ...b, tick: format(b.start, p.tick), full: format(b.start, p.full) })),
    total,
    previous,
  };
}

export function TreatedChart({ treatedDates }: { treatedDates: Date[] }) {
  const [period, setPeriod] = useState<Period>("monthly");
  const { bars, total, previous } = useMemo(() => bucketize(treatedDates, period), [treatedDates, period]);
  const change = previous > 0 ? ((total - previous) / previous) * 100 : null;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-island sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-title text-base font-semibold">Contracts treated</h2>
          <p className="text-xs text-muted-foreground">Compliance checks completed, last {PERIODS[period].unit}</p>
        </div>
        <SegmentedControl
          aria-label="Period"
          selectedKeys={[period]}
          onSelectionChange={(keys) => {
            const next = [...keys][0] as Period | undefined;
            if (next) setPeriod(next);
          }}
        >
          {(Object.keys(PERIODS) as Period[]).map((p) => (
            <SegmentedControlItem key={p} id={p}>
              {PERIODS[p].label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      <div className="mt-4 flex items-baseline gap-2">
        <span className="font-title text-3xl font-bold tabular-nums">{total}</span>
        {change !== null && (
          <Chip variant="bold" color={change >= 0 ? "lime" : "rose"}>
            {change >= 0 ? "+" : ""}
            {change.toFixed(1)}%
          </Chip>
        )}
        <span className="text-xs text-muted-foreground">
          {change !== null ? "vs the previous period" : "no earlier data to compare"}
        </span>
      </div>

      {total === 0 && previous === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          No compliance checks completed yet. Import a contract to get started.
        </p>
      )}
      <div className="mt-4 h-48 min-h-48" role="img" aria-label={`${total} contracts treated in the last ${PERIODS[period].unit}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <XAxis
              dataKey="tick"
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              content={({ active, payload }) =>
                active && payload?.[0] ? (
                  <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-island">
                    <p className="text-muted-foreground">{payload[0].payload.full}</p>
                    <p className="font-semibold tabular-nums">
                      {payload[0].payload.count} treated
                    </p>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="count" fill="var(--primary)" radius={[6, 6, 2, 2]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
