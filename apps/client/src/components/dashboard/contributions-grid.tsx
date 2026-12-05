import { useMemo } from "react";
import { addDays, differenceInCalendarDays, format, startOfDay, startOfWeek, subWeeks } from "@/lib/dates";
import { cn } from "@/lib/utils";

// Rebuilt from BoardUI's "Contributions" card (a Pro component): one cell per day over the last 53 weeks, shaded by
// how many things happened that day (actions people took, or contracts signed: the caller counts).

const WEEKS = 53;
// On phones only the most recent half-year fits without sideways scrolling.
const PHONE_WEEKS = 26;
const LEVELS = ["bg-muted", "bg-orange-200", "bg-orange-300", "bg-orange-500", "bg-orange-700"];

export const dayKey = (d: Date) => format(d, "yyyy-MM-dd");

function level(count: number, max: number) {
  if (count === 0) return 0;
  return Math.min(4, Math.ceil((count / max) * 4));
}

interface ContributionsGridProps {
  /** How many things happened each day, by "yyyy-MM-dd". */
  counts: Record<string, number>;
  /** What is counted, for the totals and tooltips: e.g. ["action", "actions"] or ["signed", "signed"]. */
  noun: [string, string];
  /** Clicking a day picks it (its details are shown by the caller). */
  onSelectDay?: (day: string) => void;
  selectedDay?: string | null;
}

/** The heatmap itself, with its totals and streaks; the card around it belongs to the caller. */
export function ContributionsGrid({ counts: byDay, noun, onSelectDay, selectedDay }: ContributionsGridProps) {
  const { weeks, total, busiest, longestStreak, currentStreak, max } = useMemo(() => {
    const today = startOfDay(new Date());
    const first = startOfWeek(subWeeks(today, WEEKS - 1), { weekStartsOn: 1 });
    const counts = new Map<string, number>(Object.entries(byDay));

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
  }, [byDay]);
  const word = (n: number) => (n === 1 ? noun[0] : noun[1]);

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-baseline gap-2">
        <span className="font-title text-3xl font-bold tabular-nums">{total}</span>
        <span className="text-xs text-muted-foreground">{word(total)} in the last 12 months</span>
      </div>

      <div
        role={onSelectDay ? "group" : "img"}
        aria-label={`Heatmap: ${total} ${word(total)} in the last 12 months, busiest day ${format(busiest.date, "MMM d")} with ${busiest.count}`}
        className="mt-4 flex gap-[3px]"
      >
        {weeks.map((week, w) => (
          <div
            key={w}
                className={cn(
              "grid flex-1 grid-rows-7 gap-[3px]",
              w < weeks.length - PHONE_WEEKS && "hidden md:grid",
            )}
          >
            {week.map((c) => {
              const key = dayKey(c.date);
              const cell = cn(
                "aspect-square w-full rounded-[2px]", LEVELS[level(c.count, max)],
                selectedDay === key && "ring-2 ring-orange-700 ring-offset-1",
              );
              const label = `${c.count} ${word(c.count)} on ${format(c.date, "EEE, MMM d")}`;
              return onSelectDay && c.count > 0 ? (
                <button key={key} type="button" title={label} aria-label={label} className={cn(cell, "cursor-pointer")}
                  onClick={() => onSelectDay(key)} />
              ) : (
                <span key={key} title={label} className={cell} />
              );
            })}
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
    </div>
  );
}
