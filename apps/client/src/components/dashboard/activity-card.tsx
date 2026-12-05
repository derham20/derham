import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format, parseISO } from "@/lib/dates";
import { ArrowCounterClockwiseIcon, XIcon } from "@phosphor-icons/react";
import { activityActions, type ActivityItem, type ActivityScope } from "@/actions/activity";
import { organizationsActions } from "@/actions/organizations";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { ListSkeleton } from "@/components/base/skeleton/presets";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { cursorColorFor } from "@/lib/collab-ws";
import { ContributionsGrid, dayKey } from "./contributions-grid";

/** What an activity entry says someone did. */
const DID: Record<string, string> = {
  "org.created": "created the organisation",
  "member.joined": "joined the organisation",
  "member.added": "added a member",
  "member.removed": "removed a member",
  "member.role_changed": "changed a member's role",
  "invite.sent": "invited someone",
  "invite.cancelled": "cancelled an invite",
  "contract.uploaded": "uploaded",
  "contract.written": "wrote",
  "contract.edited": "edited",
  "contract.updated": "saved",
  "contract.clause_updated": "edited a clause of",
  "contract.under_review": "submitted for review",
  "contract.approved": "approved",
  "contract.rejected": "rejected",
  "contract.changes_requested": "requested changes to",
  "contract.signed": "signed",
  "contract.draft": "moved back to draft",
  "contract.deleted": "deleted",
  "contract.exported": "exported",
  "comment.created": "commented on",
  "policy.created": "created a policy",
  "policy.updated": "updated a policy",
};

function Entry({ item }: { item: ActivityItem }) {
  const did = DID[item.action_type] ?? item.action_type.replace(/[._]/g, " ");
  const name = item.actor.full_name || item.actor.email;
  return (
    <li className="flex items-start gap-2.5 py-2 text-sm">
      <span
        aria-hidden
        className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
        style={{ backgroundColor: cursorColorFor(item.actor.id) }}
      >
        {name.trim().charAt(0).toUpperCase()}
      </span>
      <p className="min-w-0 flex-1">
        <span className="font-semibold">{name}</span> {did}{" "}
        {item.target_type === "contract" && item.contract_name && (
          <Link to="/contracts/$id" params={{ id: item.target_id }} className="font-medium text-orange-700 hover:underline" dir="auto">
            {item.contract_name}
          </Link>
        )}
      </p>
      <time className="shrink-0 text-xs text-muted-foreground" dateTime={item.created_at}>
        {format(new Date(item.created_at), "HH:mm")}
      </time>
    </li>
  );
}

/** One day's actions under the grid. */
function DayDetails({ day, scope, onClose }: { day: string; scope: ActivityScope; onClose: () => void }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["activity", "day", scope, day],
    queryFn: () => activityActions.getActivityOnDay(day, scope),
  });
  return (
    <div className="mt-4 border-t pt-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{format(parseISO(day), "EEEE d MMMM yyyy")}</h3>
        <Button variant="ghost" size="icon-sm" aria-label="Close the day" onClick={onClose}>
          <XIcon className="size-4" />
        </Button>
      </div>
      {isLoading && <ListSkeleton label="Loading the day's activity" rows={3} />}
      {isError && (
        <div className="flex items-center justify-between gap-3 py-2 text-sm">
          <span className="text-muted-foreground">Couldn't load that day.</span>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Retry
          </Button>
        </div>
      )}
      {data && data.length === 0 && <p className="py-2 text-sm text-muted-foreground">Nothing was done that day.</p>}
      {data && data.length > 0 && <ul className="max-h-72 divide-y overflow-y-auto">{data.map((i) => <Entry key={i.id} item={i} />)}</ul>}
    </div>
  );
}

/**
 * The home page's activity: what people did each day (owners: everyone in the organisation, or just themselves;
 * members: themselves), and the contracts signed. A day opens its list of who did what.
 */
export function ActivityCard({ closedDates }: { closedDates: Date[] }) {
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const isOwner = org?.role === "owner";
  const [tab, setTab] = useState<"activity" | "closed">("activity");
  const [scope, setScope] = useState<ActivityScope>("team");
  const effectiveScope: ActivityScope = isOwner ? scope : "mine";
  const [day, setDay] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["activity", "contributions", effectiveScope],
    queryFn: () => activityActions.getContributions(effectiveScope),
    enabled: tab === "activity" && !!org,
  });
  const counts = Object.fromEntries((data?.days ?? []).map((d) => [d.date, d.count]));
  const closed: Record<string, number> = {};
  for (const d of closedDates) closed[dayKey(d)] = (closed[dayKey(d)] ?? 0) + 1;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-island sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-title text-base font-semibold">{tab === "activity" ? "Activity" : "Contracts closed"}</h2>
          <p className="text-xs text-muted-foreground">
            {tab === "closed"
              ? "Contracts signed per day, last 12 months"
              : effectiveScope === "team"
                ? "Everything your team did, per day: contracts, edits, reviews, signatures"
                : "Everything you did, per day: contracts, edits, reviews, signatures"}
          </p>
        </div>
        <SegmentedControl
          aria-label="What to show"
          selectedKeys={[tab]}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next === "activity" || next === "closed") {
              setTab(next);
              setDay(null);
            }
          }}
        >
          <SegmentedControlItem id="activity">Activity</SegmentedControlItem>
          <SegmentedControlItem id="closed">Signed</SegmentedControlItem>
        </SegmentedControl>
      </div>

      {tab === "activity" && isOwner && (
        <SegmentedControl
          aria-label="Whose activity"
          className="mt-3 self-start"
          selectedKeys={[scope]}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next === "team" || next === "mine") {
              setScope(next);
              setDay(null);
            }
          }}
        >
          <SegmentedControlItem id="team">Team</SegmentedControlItem>
          <SegmentedControlItem id="mine">Mine</SegmentedControlItem>
        </SegmentedControl>
      )}

      <div className="mt-4">
        {tab === "closed" ? (
          <ContributionsGrid counts={closed} noun={["signed", "signed"]} />
        ) : isLoading || !org ? (
          <Skeleton className="h-40 w-full rounded-lg" />
        ) : isError ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">Couldn't load the activity.</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <ArrowCounterClockwiseIcon className="size-4" />
              Retry
            </Button>
          </div>
        ) : (
          <>
            <ContributionsGrid counts={counts} noun={["action", "actions"]} onSelectDay={setDay} selectedDay={day} />
            {day && <DayDetails day={day} scope={effectiveScope} onClose={() => setDay(null)} />}
          </>
        )}
      </div>
    </section>
  );
}
