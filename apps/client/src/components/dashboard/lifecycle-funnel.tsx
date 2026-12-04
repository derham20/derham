import { Fragment, useMemo, useState } from "react";
import { subDays } from "date-fns";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { ContractStatus, type ContractDocument } from "@/actions/contracts";
import { isTreated } from "@/lib/contract-status";
import { cn } from "@/lib/utils";

// Rebuilt from BoardUI's "Funnel Chart Card" (a Pro component) with free
// parts: one column per stage sized to its share of "Added", tapering into the
// next; hovering or focusing a stage dims the others and swaps the headline.

type Range = "7d" | "30d" | "all";
const RANGES: { id: Range; label: string; days?: number }[] = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "all", label: "All time" },
];

const STAGES: { name: string; verb: string; tone: string; taper: string; match: (c: ContractDocument) => boolean }[] = [
  { name: "Added", verb: "added", tone: "bg-orange-500", taper: "fill-orange-500/25", match: () => true },
  { name: "Analysed", verb: "analysed", tone: "bg-orange-400", taper: "fill-orange-400/25", match: isTreated },
  {
    name: "Approved",
    verb: "approved",
    tone: "bg-orange-300",
    taper: "fill-orange-300/30",
    match: (c) => c.status === ContractStatus.APPROVED || c.status === ContractStatus.SIGNED,
  },
  { name: "Signed", verb: "signed", tone: "bg-orange-200", taper: "", match: (c) => c.status === ContractStatus.SIGNED },
];

export function LifecycleFunnel({ contracts }: { contracts: ContractDocument[] }) {
  const [range, setRange] = useState<Range>("all");
  const [active, setActive] = useState<number | null>(null);

  const stages = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days;
    const since = days ? subDays(new Date(), days) : null;
    const inRange = since ? contracts.filter((c) => new Date(c.created_at) >= since) : contracts;
    const added = inRange.length;
    return STAGES.map((s) => {
      const count = inRange.filter(s.match).length;
      return { ...s, count, pct: added ? Math.round((count / added) * 100) : 0 };
    });
  }, [contracts, range]);

  const added = stages[0].count;
  const focus = stages[active ?? 1];

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-island sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-title text-base font-semibold">Contract lifecycle</h2>
          <p className="text-xs text-muted-foreground">Share of added contracts reaching each stage</p>
        </div>
        <SegmentedControl
          aria-label="Period"
          selectedKeys={[range]}
          onSelectionChange={(keys) => {
            const next = [...keys][0] as Range | undefined;
            if (next) setRange(next);
          }}
        >
          {RANGES.map((r) => (
            <SegmentedControlItem key={r.id} id={r.id}>
              {r.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      <p className="mt-4 flex items-baseline gap-2" aria-live="polite">
        <span className="font-title text-3xl font-bold tabular-nums">{added ? `${focus.pct}%` : "–"}</span>
        <span className="text-xs text-muted-foreground">
          {added ? `${focus.count} of ${added} ${focus.verb}` : "No contracts added in this period"}
        </span>
      </p>

      <div className="mt-4 flex h-48 items-end" onMouseLeave={() => setActive(null)}>
        {stages.map((s, i) => {
          const h = added ? Math.max(s.pct, 4) : 4; // keep empty stages visible
          const next = stages[i + 1];
          const nextH = next ? (added ? Math.max(next.pct, 4) : 4) : 0;
          const dim = active !== null && active !== i;
          return (
            <Fragment key={s.name}>
              <div
                tabIndex={0}
                aria-label={`${s.name}: ${s.count}, ${s.pct}% of added`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className={cn(
                  "relative flex h-full min-w-0 flex-1 items-end rounded-xl outline-none transition-opacity duration-200 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                  dim && "opacity-40",
                )}
              >
                <div
                  className={cn("relative w-full rounded-xl transition-[height] duration-500 motion-reduce:transition-none", s.tone)}
                  style={{ height: `${h}%` }}
                >
                  {added > 0 && (
                    <span
                      className={cn(
                        "absolute left-1/2 -translate-x-1/2 rounded-full bg-white px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground shadow-sm",
                        // Short bars can't hold the pill: sit it on top instead.
                        h < 22 ? "bottom-full mb-1.5 border" : "top-2",
                      )}
                    >
                      {s.pct}%
                    </span>
                  )}
                </div>
              </div>
              {next && (
                <svg
                  aria-hidden
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className={cn("h-full w-3 shrink-0 sm:w-5", dim && active !== i + 1 && "opacity-40")}
                >
                  <polygon points={`0,${100 - h} 100,${100 - nextH} 100,100 0,100`} className={s.taper} />
                </svg>
              )}
            </Fragment>
          );
        })}
      </div>

      <div className="mt-3 flex" aria-hidden>
        {stages.map((s, i) => (
          <Fragment key={s.name}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold tabular-nums">{s.count}</p>
              <p className="truncate text-xs text-muted-foreground">{s.name}</p>
            </div>
            {i < stages.length - 1 && <div className="w-3 shrink-0 sm:w-5" />}
          </Fragment>
        ))}
      </div>
    </section>
  );
}
