import { useQuery } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict } from "@/lib/dates";
import {
  ArrowCounterClockwiseIcon,
  CircleNotchIcon,
  CloudArrowUpIcon,
  EyeIcon,
  PulseIcon,
} from "@phosphor-icons/react";
import type { ContractVersionEntry } from "@/actions/contracts";
import { organizationsActions } from "@/actions/organizations";
import { useContractVersions } from "@/actions/hooks/use-contracts";
import { useSyncContract } from "@/actions/hooks/use-integrations";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { cursorColorFor } from "@/lib/collab-ws";
import { cn } from "@/lib/utils";

/** What a version was: the upload or first draft, a live edit, a clause edit, a status change… */
function describe(entry: ContractVersionEntry): string {
  if (entry.version === 1) return "created this contract";
  const fields = entry.changed_fields;
  if (fields.includes("status")) return fields.includes("signature") ? "signed it" : "changed its status";
  if (fields.includes("clauses")) return "edited a clause";
  if (fields.includes("content")) return entry.sections.length ? "edited it live" : "edited the text";
  if (fields.includes("file_name") || fields.includes("category")) return "renamed or recategorised it";
  return "saved it";
}

function Initial({ name, id }: { name: string; id: string | null }) {
  return (
    <span
      aria-hidden
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ring-2 ring-card"
      style={{ backgroundColor: id ? cursorColorFor(id) : "#78716c" }}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

interface ContractActivityProps {
  contractId: string;
  /** The version open in the document, if not the latest: its row is marked. */
  viewedVersion?: number | null;
  onViewVersion?: (version: number) => void;
}

/**
 * Who changed the contract, what and when: one entry per saved version, with its author and co-authors, where it
 * changed and by how much. A version whose text is kept opens in the document.
 */
export function ContractActivity({ contractId, viewedVersion, onViewVersion }: ContractActivityProps) {
  const { data: versions, isLoading, isError, refetch } = useContractVersions(contractId);
  const { data: members } = useQuery({ queryKey: ["org", "members"], queryFn: organizationsActions.getMembers });
  const names = new Map((members ?? []).map((m) => [m.user_id, m.full_name || m.email]));
  const nameOf = (id: string | null) => (id && names.get(id)) || "A former member";
  const syncContract = useSyncContract();

  return (
    <div className="p-6 border rounded-xl shadow-island bg-card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold flex items-center gap-2">
          <PulseIcon className="size-5 text-orange-700" />
          Activity
        </h3>
        <Button
          variant="outline"
          size="sm"
          disabled={syncContract.isPending}
          onClick={() => syncContract.mutate(contractId)}
          title="Push this contract's latest status and compliance summary to connected integrations"
        >
          {syncContract.isPending ? <CircleNotchIcon className="size-4 animate-spin" /> : <CloudArrowUpIcon className="size-4" />}
          Sync now
        </Button>
      </div>

      {isLoading && <ListSkeleton label="Loading activity" rows={4} />}

      {isError && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Couldn't load the activity.</span>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Retry
          </Button>
        </div>
      )}

      {!isLoading && !isError && versions?.length === 0 && (
        <p className="text-sm text-muted-foreground">No activity yet on this contract.</p>
      )}

      <ol className="space-y-2">
        {versions?.map((entry) => {
          const people = [entry.author_id, ...entry.co_author_ids];
          const who = people.map(nameOf);
          const label = who.length === 1 ? who[0] : `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}`;
          const when = new Date(entry.created_at);
          const latest = entry.version === versions[0]?.version;
          const open = viewedVersion === entry.version || (viewedVersion == null && latest);
          return (
            <li
              key={entry.id}
              id={`version-${entry.version}`}
              className={cn("flex gap-3 rounded-lg border p-3 text-sm", open && "border-orange-300 bg-orange-50/60")}
            >
              <span className="flex -space-x-2">
                {people.slice(0, 3).map((id, i) => <Initial key={`${id}-${i}`} id={id} name={nameOf(id)} />)}
              </span>
              <div className="min-w-0 flex-1">
                <p>
                  <span className="font-semibold">{label}</span> {describe(entry)}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/70">v{entry.version}{latest && " · latest"}</span>
                  {entry.diff_summary.changed && entry.version > 1 && (
                    <span className="font-medium">
                      <span className="text-green-700">+{entry.diff_summary.lines_added}</span>{" "}
                      <span className="text-destructive">−{entry.diff_summary.lines_removed}</span>
                    </span>
                  )}
                  {entry.sections.length > 0 && (
                    <span className="truncate" dir="auto" title={entry.sections.join(", ")}>
                      in {entry.sections.slice(0, 2).join(", ")}
                    </span>
                  )}
                  <time dateTime={entry.created_at} title={format(when, "d MMM yyyy, HH:mm")}>
                    {formatDistanceToNowStrict(when, { addSuffix: true })}
                  </time>
                </p>
              </div>
              {onViewVersion && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 self-center"
                  disabled={!entry.kept || open}
                  title={entry.kept ? undefined : "Saved before versions kept their text: it can't be opened"}
                  onClick={() => onViewVersion(entry.version)}
                >
                  <EyeIcon className="size-4" />
                  {open ? "Open" : "View"}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
