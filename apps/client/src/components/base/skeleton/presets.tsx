import { cx } from "@/utils/cx";
import { Skeleton, SkeletonText } from "./skeleton";

// Loading placeholders shaped like the content they stand in for, built on
// BoardUI's Skeleton. Each one is a labelled busy region for screen readers.

interface PresetProps {
  /** What is loading, read by screen readers ("Loading contracts"). */
  label: string;
  className?: string;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Mirrors a .bui-table: a muted header row, then bordered rows. */
export function TableSkeleton({ label, rows = 5, columns = 5, className }: PresetProps & { rows?: number; columns?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={cx("w-full overflow-hidden", className)}>
      <div className="flex gap-6 border-b bg-muted/60 p-4">
        {range(columns).map((c) => (
          <Skeleton key={c} shape="text" className="h-4 flex-1" />
        ))}
      </div>
      {range(rows).map((r) => (
        <div key={r} className="flex gap-6 border-b p-4 last:border-0">
          {range(columns).map((c) => (
            <Skeleton key={c} shape="text" className={cx("h-4 flex-1", c === 0 && "max-w-10")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Stacked bordered rows (feeds, members, comments): a title line and a meta line. */
export function ListSkeleton({ label, rows = 3, avatar = false, className }: PresetProps & { rows?: number; avatar?: boolean }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={cx("flex flex-col gap-3", className)}>
      {range(rows).map((r) => (
        <div key={r} className="flex items-center gap-3 rounded-lg border p-4">
          {avatar && <Skeleton shape="circle" className="size-9 shrink-0" />}
          <SkeletonText lines={2} className="flex-1" />
        </div>
      ))}
    </div>
  );
}

/** Label + pill field pairs, for settings and forms. */
export function FormSkeleton({ label, fields = 3, className }: PresetProps & { fields?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={cx("flex flex-col gap-4", className)}>
      {range(fields).map((f) => (
        <div key={f} className="flex flex-col gap-1.5">
          <Skeleton shape="text" className="h-4 w-32" />
          <Skeleton shape="circle" className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}
