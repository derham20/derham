import { useMemo, useState } from "react";
import { subDays } from "date-fns";
import { CalendarBlankIcon } from "@phosphor-icons/react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Chip } from "@/components/base/badges/chip";
import { ContractStatus, type ContractDocument } from "@/actions/contracts";
import { isTreated } from "@/lib/contract-status";
import { cn } from "@/lib/utils";

// Colours: Derham's orange ramp (ink-orange → primary → secondary → peach),
// darkest for the widest stage.
// Look modelled on BoardUI's Pro "Funnel Chart Card" (from its public
// screenshot; no Pro source used): S-curved bands sized to their share of the
// first stage, haloed, a % pill per stage, swatched footer tiles. Hovering or
// focusing a stage dims the others and swaps the headline.

type Range = "7" | "30" | "90" | "all";
const RANGES: { id: Range; label: string }[] = [
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
  { id: "all", label: "All time" },
];

const STAGES: { name: string; verb: string; color: string; swatch: string; match: (c: ContractDocument) => boolean }[] = [
  { name: "Added", verb: "added", color: "var(--color-orange-700)", swatch: "bg-orange-700", match: () => true },
  { name: "Analysed", verb: "analysed", color: "var(--primary)", swatch: "bg-primary", match: isTreated },
  {
    name: "Approved",
    verb: "approved",
    color: "var(--secondary)",
    swatch: "bg-secondary",
    match: (c) => c.status === ContractStatus.APPROVED || c.status === ContractStatus.SIGNED,
  },
  { name: "Signed", verb: "signed", color: "var(--color-orange-200)", swatch: "bg-orange-200", match: (c) => c.status === ContractStatus.SIGNED },
];

// SVG geometry: each stage is a 100-wide slot in a 400×100 box, bands centred on y=50.
const SLOT = 100;
const GAP = 1.5; // white seam between stages
const MAX_H = 76;
const MIN_H = 4;
const HALOS = [
  { grow: 14, opacity: 0.14 },
  { grow: 7, opacity: 0.22 },
];

/** A band that holds height `h` for 40% of its slot, then S-curves to `next`. */
function bandPath(i: number, h: number, next: number) {
  const x0 = i * SLOT + GAP;
  const x1 = (i + 1) * SLOT - GAP;
  const xs = x0 + (x1 - x0) * 0.4;
  const xm = (xs + x1) / 2;
  const t0 = 50 - h / 2;
  const t1 = 50 - next / 2;
  const b0 = 50 + h / 2;
  const b1 = 50 + next / 2;
  return `M${x0},${t0} L${xs},${t0} C${xm},${t0} ${xm},${t1} ${x1},${t1} L${x1},${b1} C${xm},${b1} ${xm},${b0} ${xs},${b0} L${x0},${b0} Z`;
}

function countStages(contracts: ContractDocument[]) {
  return STAGES.map((s) => contracts.filter(s.match).length);
}

export function LifecycleFunnel({ contracts }: { contracts: ContractDocument[] }) {
  const [range, setRange] = useState<Range>("7");
  const [active, setActive] = useState<number | null>(null);

  const { counts, previousAdded } = useMemo(() => {
    if (range === "all") return { counts: countStages(contracts), previousAdded: null };
    const days = Number(range);
    const now = new Date();
    const since = subDays(now, days);
    const before = subDays(now, days * 2);
    const created = (c: ContractDocument) => new Date(c.created_at);
    return {
      counts: countStages(contracts.filter((c) => created(c) >= since)),
      previousAdded: contracts.filter((c) => created(c) >= before && created(c) < since).length,
    };
  }, [contracts, range]);

  const added = counts[0];
  const pct = (n: number) => (added ? Math.round((n / added) * 100) : 0);
  const height = (n: number) => (added ? Math.max((n / added) * MAX_H, MIN_H) : MIN_H);
  const change = previousAdded ? ((added - previousAdded) / previousAdded) * 100 : null;
  const focus = active ?? 0;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border bg-background-secondary-default p-4 shadow-island sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm text-muted-foreground">
            {active === null ? "Contract lifecycle" : `${STAGES[focus].name}, ${pct(counts[focus])}% of added`}
          </h2>
          <p className="mt-1 flex items-center gap-2" aria-live="polite">
            <span className="font-title text-3xl font-bold tabular-nums">{counts[focus]}</span>
            {active === null && change !== null && (
              <Chip variant="subtle" color={change >= 0 ? "lime" : "rose"}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(1)}%
              </Chip>
            )}
          </p>
        </div>
        <Select value={range} onValueChange={(v) => setRange(v as Range)}>
          <SelectTrigger aria-label="Period" className="w-auto shrink-0 gap-2 rounded-xl bg-card">
            <CalendarBlankIcon aria-hidden className="size-4 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {RANGES.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="relative mt-4 h-44 sm:h-52" onMouseLeave={() => setActive(null)}>
        <svg aria-hidden viewBox={`0 0 ${SLOT * STAGES.length} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full">
          {STAGES.map((s, i) => {
            const h = height(counts[i]);
            const next = i < STAGES.length - 1 ? height(counts[i + 1]) : h;
            return (
              <g
                key={s.name}
                style={{ fill: s.color }}
                className={cn(
                  "transition-opacity duration-200 motion-reduce:transition-none",
                  active !== null && active !== i && "opacity-30",
                )}
              >
                {HALOS.map((halo) => (
                  <path key={halo.grow} d={bandPath(i, h + halo.grow, next + halo.grow)} opacity={halo.opacity} />
                ))}
                <path d={bandPath(i, h, next)} />
              </g>
            );
          })}
        </svg>
        {/* Focus/hover targets and % pills, one per stage slot. */}
        <div className="absolute inset-0 flex">
          {STAGES.map((s, i) => (
            <div
              key={s.name}
              tabIndex={0}
              aria-label={`${s.name}: ${counts[i]}, ${pct(counts[i])}% of added`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="flex flex-1 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className={cn(
                  "rounded-full bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground shadow-sm transition-opacity motion-reduce:transition-none",
                  active !== null && active !== i && "opacity-40",
                )}
              >
                {pct(counts[i])}%
              </span>
            </div>
          ))}
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STAGES.map((s, i) => (
          <div key={s.name} className="rounded-xl bg-card px-3 py-2.5">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <span aria-hidden className={cn("size-3 shrink-0 rounded-[4px]", s.swatch)} />
              <span className="truncate">{s.name}</span>
            </dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{counts[i]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
