import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowCounterClockwiseIcon, GitCommitIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { format, formatDistanceToNowStrict } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { activityActions, type ChangePerson, type ContractChange } from "@/actions/activity";
import { cursorColorFor } from "@/lib/collab-ws";

const nameOf = (p: ChangePerson | null) => (p ? p.full_name || p.email : "A former member");

/** "Amina", "Amina and Karim", "Amina, Karim and Sara". */
function people(change: ContractChange): string {
  const list = [nameOf(change.author), ...change.co_authors.map(nameOf)];
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

function Initial({ person }: { person: ChangePerson | null }) {
  return (
    <span
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ring-2 ring-card"
      style={{ backgroundColor: person ? cursorColorFor(person.id) : "#78716c" }}
      aria-hidden
    >
      {nameOf(person).trim().charAt(0).toUpperCase()}
    </span>
  );
}

function ChangeRow({ change }: { change: ContractChange }) {
  const when = new Date(change.created_at);
  return (
    <li className="flex gap-3 py-3">
      <span className="flex -space-x-2">
        <Initial person={change.author} />
        {change.co_authors.slice(0, 2).map((p) => (
          <Initial key={p.id} person={p} />
        ))}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-semibold">{people(change)}</span>{" "}
          {change.kind === "edited" ? "edited" : "saved"}{" "}
          <Link
            to="/contracts/$id"
            params={{ id: change.contract_id }}
            // The contract route reads ?tab= loosely (useTabs) and declares no search schema to type it with.
            search={{ tab: "history" } as never}
            className="font-semibold text-orange-700 hover:underline"
          >
            {change.contract_name}
          </Link>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <GitCommitIcon className="size-3.5" aria-hidden />v{change.version}
          </span>
          <span className="font-medium">
            <span className="text-green-700">+{change.lines_added}</span>{" "}
            <span className="text-destructive">−{change.lines_removed}</span>
          </span>
          {change.sections.length > 0 && (
            <span className="truncate" title={change.sections.join(", ")}>
              in {change.sections.slice(0, 2).join(", ")}
              {change.sections.length > 2 && ` +${change.sections.length - 2}`}
            </span>
          )}
          <time dateTime={change.created_at} title={format(when, "MMM d, yyyy h:mm a")}>
            {formatDistanceToNowStrict(when, { addSuffix: true })}
          </time>
        </p>
      </div>
    </li>
  );
}

/** The organisation's recent changes to contract text, newest first: who changed what, like a commit log. */
export function RecentChanges() {
  const { data, isLoading, isError, refetch, isRefetching, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ["activity", "changes"],
      queryFn: ({ pageParam }) => activityActions.getContractChanges(pageParam),
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => last.next_before ?? undefined,
      refetchInterval: 30_000, // live edits land every minute or so
    });
  const changes = data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section
      aria-labelledby="recent-changes-title"
      className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4 shadow-island sm:p-5"
    >
      <h2 id="recent-changes-title" className="flex items-center gap-2 font-title text-base font-semibold">
        <UsersThreeIcon className="size-5 text-orange-700" aria-hidden />
        Recent changes
      </h2>

      {isLoading && <ListSkeleton label="Loading recent changes" rows={4} />}

      {isError && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Couldn't load recent changes.</span>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isRefetching}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Retry
          </Button>
        </div>
      )}

      {!isLoading && !isError && changes.length === 0 && (
        <p className="py-4 text-sm text-muted-foreground">
          No changes yet. Edits to your contracts will show up here, with who made them.
        </p>
      )}

      {changes.length > 0 && (
        <ul className="divide-y">
          {changes.map((change) => (
            <ChangeRow key={change.id} change={change} />
          ))}
        </ul>
      )}

      {hasNextPage && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
          {isFetchingNextPage ? "Loading…" : "Show older changes"}
        </Button>
      )}
    </section>
  );
}
