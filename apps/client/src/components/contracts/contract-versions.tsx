import { useState } from "react";
import { format } from "@/lib/dates";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowCounterClockwiseIcon,
  ClockCounterClockwiseIcon,
  HashIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/base/table/table";
import { Pagination } from "@/components/base/pagination/pagination";
import { TableSkeleton } from "@/components/base/skeleton/presets";
import { useContractVersions } from "@/actions/hooks/use-contracts";
import type { ContractVersionEntry } from "@/actions/contracts";
import { organizationsActions } from "@/actions/organizations";

/** "Amina", "Amina and Karim", "Amina, Karim and Sara": the author first, then co-authors. */
function authorsOf(entry: ContractVersionEntry, names: Map<string, string>): string {
  const ids = [entry.author_id, ...entry.co_author_ids].filter((id): id is string => !!id);
  const list = ids.map((id) => names.get(id) ?? "A former member");
  if (list.length === 0) return "A former member";
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

function describeChange(entry: ContractVersionEntry): string {
  if (entry.changed_fields.length === 0) return "No tracked fields changed";
  const labels = entry.changed_fields.map((f) =>
    f === "clauses" ? "clause text" : f
  );
  return `Changed ${labels.join(", ")}`;
}

function DiffBadge({ diff }: { diff: ContractVersionEntry["diff_summary"] }) {
  if (!diff.changed) {
    return <span className="text-xs text-muted-foreground">No content change</span>;
  }
  return (
    <span className="text-xs font-medium">
      <span className="text-green-700">+{diff.lines_added}</span>{" "}
      <span className="text-destructive">-{diff.lines_removed}</span>
    </span>
  );
}

const PAGE_SIZE = 10;

interface ContractVersionsProps {
  contractId: string;
  // Set when an Activity entry's "v{N}" link is clicked (#47 follow-up) —
  // rings that row so the jump from Activity is visible, not just a
  // silent scroll.
  highlightedVersion?: number | null;
  /** Narrow column (contract page rail): version, change and date only. */
  compact?: boolean;
}

export function ContractVersions({ contractId, highlightedVersion, compact = false }: ContractVersionsProps) {
  const { data: versions, isLoading, error, refetch } = useContractVersions(contractId);
  // Names for the authors; while they load (or if they fail) the rows still show, with names filled in after.
  const { data: members } = useQuery({ queryKey: ["org", "members"], queryFn: organizationsActions.getMembers });
  const names = new Map((members ?? []).map((m) => [m.user_id, m.full_name || m.email]));

  // A jump from Activity ("v{N}") opens the page holding that version, so the
  // parent's scrollIntoView finds its anchor. Render-time, no effect.
  const [page, setPage] = useState(1);
  const [jumpedTo, setJumpedTo] = useState<number | null>(null);
  if (versions && (highlightedVersion ?? null) !== jumpedTo) {
    setJumpedTo(highlightedVersion ?? null);
    const i = versions.findIndex((v) => v.version === highlightedVersion);
    if (i >= 0) setPage(Math.floor(i / PAGE_SIZE) + 1);
  }
  const totalPages = Math.max(1, Math.ceil((versions?.length ?? 0) / PAGE_SIZE));
  const current = Math.min(page, totalPages);

  return (
    <div className="p-6 border rounded-xl shadow-island bg-card">
      <h3 className="text-lg font-semibold flex items-center gap-2 mb-4">
        <ClockCounterClockwiseIcon className="size-5 text-orange-700" />
        Versions
      </h3>

      {isLoading && <TableSkeleton label="Loading version history" rows={3} columns={6} />}

      {!isLoading && error && (
        <div className="text-center py-8">
          <p className="text-sm text-muted-foreground mb-3">
            Couldn't load version history.
          </p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Retry
          </Button>
        </div>
      )}

      {!isLoading && !error && versions?.length === 0 && (
        <p className="text-sm text-muted-foreground py-4">
          No saves recorded yet. Every edit you make will show up here.
        </p>
      )}

      {!isLoading && !error && !!versions?.length && (
        <Table aria-label="Version history" size={compact ? "sm" : "md"}>
          <TableHeader>
            <TableColumn isRowHeader>Version</TableColumn>
            <TableColumn>Change</TableColumn>
            {!compact && <TableColumn>Diff</TableColumn>}
            {!compact && <TableColumn>Content hash</TableColumn>}
            {!compact && <TableColumn>Author</TableColumn>}
            <TableColumn>When</TableColumn>
          </TableHeader>
          <TableBody items={versions.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)}>
            {(entry) => (
              <TableRow
                id={entry.id}
                className={
                  entry.version === highlightedVersion
                    ? "bg-primary/5 ring-2 ring-inset ring-primary/40"
                    : undefined
                }
              >
                <TableCell className="font-medium tabular-nums">
                  {/* Scroll anchor for contracts.$id (?version=): React Aria keeps row ids as keys. */}
                  <span id={`version-${entry.version}`}>v{entry.version}</span>
                </TableCell>
                <TableCell>
                  {describeChange(entry)}
                  {compact && (
                    <span className="block text-xs text-muted-foreground">by {authorsOf(entry, names)}</span>
                  )}
                </TableCell>
                {!compact && (
                  <TableCell>
                    <DiffBadge diff={entry.diff_summary} />
                  </TableCell>
                )}
                {!compact && (
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1" title={entry.content_hash}>
                      <HashIcon className="size-3" />
                      {entry.content_hash.slice(0, 10)}
                    </span>
                  </TableCell>
                )}
                {!compact && (
                  <TableCell className="text-xs text-muted-foreground">{authorsOf(entry, names)}</TableCell>
                )}
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                  {format(new Date(entry.created_at), "MMM d, h:mm a")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}

      {!isLoading && !error && !!versions?.length && (
        <Pagination
          page={current}
          totalPages={totalPages}
          onChange={setPage}
          aria-label="Version pages"
          className="mt-4"
        />
      )}
    </div>
  );
}
