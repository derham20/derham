import { useMemo } from "react";
import { addDays, differenceInCalendarDays, format, startOfDay, startOfWeek, subWeeks } from "date-fns";
import { cn } from "@/lib/utils";

// Rebuilt from BoardUI's "Contributions" card (a Pro component): one cell per
// day over the last 53 weeks, counting contracts closed (signed) that day.
// Uses signature.signed_at, the only real closing timestamp: approved and
// rejected contracts don't record when their status changed.

const WEEKS = 53;
// On phones only the most recent half-year fits without sideways scrolling.
const PHONE_WEEKS = 26;
const LEVELS = ["bg-muted", "bg-orange-200", "bg-orange-300", "bg-orange-500", "bg-orange-700"];

const dayKey = (d: Date) => format(d, "yyyy-MM-dd");

function level(count: number, max: number) {
  if (count === 0) return 0;
  return Math.min(4, Math.ceil((count / max) * 4));
}

export function ContributionsGrid({ closedDates }: { closedDates: Date[] }) {
  const { weeks, total, busiest, longestStreak, currentStreak, max } = useMemo(() => {
    const today = startOfDay(new Date());
    const first = startOfWeek(subWeeks(today, WEEKS - 1), { weekStartsOn: 1 });
    const counts = new Map<string, number>();
    for (const d of closedDates) {
      if (d >= first) counts.set(dayKey(d), (counts.get(dayKey(d)) ?? 0) + 1);
    }

    const days = differenceInCalendarDays(today, first) + 1;
    const cells = Array.from({ length: days }, (_, i) => {
      const date = addDays(first, i);
      return { date, count: counts.get(dayKey(date)) ?? 0 };
    });

    let longest = 0;
    let run = 0;
    for (const c of cells) {
      run = c.count > 0 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    // Today with no activity yet doesn't break the current streak.
    let current = 0;
    for (let i = cells.length - 1; i >= 0; i--) {
      if (cells[i].count > 0) current++;
      else if (i !== cells.length - 1) break;
    }

    const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => cells.slice(w * 7, w * 7 + 7));
    const busiest = cells.reduce((a, b) => (b.count > a.count ? b : a), cells[0]);
    return {
      weeks,
      total: cells.reduce((a, c) => a + c.count, 0),
      busiest,
      longestStreak: longest,
      currentStreak: current,
      max: Math.max(1, ...cells.map((c) => c.count)),
    };
  }, [closedDates]);

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-island sm:p-5">
      <h2 className="font-title text-base font-semibold">Contracts closed</h2>
      <p className="text-xs text-muted-foreground">Contracts signed per day, last 12 months</p>

      <div className="mt-4 flex items-baseline gap-2">
        <span className="font-title text-3xl font-bold tabular-nums">{total}</span>
        <span className="text-xs text-muted-foreground">signed in the last 12 months</span>
      </div>
      {total === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          No contracts signed yet. Each signature lights up its day.
        </p>
      )}

      <div
        role="img"
        aria-label={`Contracts closed heatmap: ${total} signed in the last 12 months, busiest day ${format(busiest.date, "MMM d")} with ${busiest.count}`}
        className="mt-4 flex gap-[3px]"
      >
        {weeks.map((week, w) => (
          <div
            key={w}
            aria-hidden
            className={cn(
              "grid flex-1 grid-rows-7 gap-[3px]",
              w < weeks.length - PHONE_WEEKS && "hidden md:grid",
            )}
          >
            {week.map((c) => (
              <span
                key={dayKey(c.date)}
                title={`${c.count} signed on ${format(c.date, "EEE, MMM d")}`}
                className={cn("aspect-square w-full rounded-[2px]", LEVELS[level(c.count, max)])}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-end gap-1 text-[10px] text-muted-foreground" aria-hidden>
        Less
        {LEVELS.map((l) => (
          <span key={l} className={cn("size-2.5 rounded-[3px]", l)} />
        ))}
        More
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-3 border-t pt-4 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Busiest day</dt>
          <dd className="font-semibold tabular-nums">
            {busiest.count > 0 ? (
              `${busiest.count} · ${format(busiest.date, "MMM d")}`
            ) : (
              <span className="text-xs font-normal text-muted-foreground">No activity yet</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Longest streak</dt>
          <dd className="font-semibold tabular-nums">{longestStreak} days</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Current streak</dt>
          <dd className="font-semibold tabular-nums">{currentStreak} days</dd>
        </div>
      </dl>
    </section>
  );
}
