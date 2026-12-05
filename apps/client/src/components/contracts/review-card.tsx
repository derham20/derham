import { CheckCircleIcon, HourglassIcon, NotePencilIcon, XCircleIcon, type Icon } from "@phosphor-icons/react";
import { format } from "@/lib/dates";
import { ContractStatus, type ContractDocument, type ContractReview } from "@/actions/contracts";
import { cx } from "@/utils/cx";

const DECISION: Record<ContractReview["decision"], { label: string; icon: Icon; tone: string }> = {
  approved: { label: "Approved", icon: CheckCircleIcon, tone: "bg-green-500/10 text-green-700" },
  rejected: { label: "Rejected", icon: XCircleIcon, tone: "bg-red-500/10 text-red-700" },
  changes_requested: { label: "Changes requested", icon: NotePencilIcon, tone: "bg-orange-500/10 text-orange-700" },
};

const ROLE: Record<ContractReview["reviewer_role"], string> = { owner: "Owner", legal: "Legal" };

/**
 * FR-WF-02: where the contract stands in review. While it waits, who can decide; once decided, who decided, when,
 * their note and, on changes requested, the clauses to change (each one leads to its clause). Nothing for a draft
 * that was never reviewed.
 */
export function ReviewCard({
  contract,
  onShowClause,
}: {
  contract: ContractDocument;
  onShowClause: (clauseId: string) => void;
}) {
  const review = contract.review;
  const waiting = contract.status === ContractStatus.UNDER_REVIEW;
  if (!review && !waiting) return null;

  return (
    <section aria-label="Review" className="flex flex-col gap-2.5 rounded-2xl border bg-card p-4 shadow-island">
      {waiting && (
        <p className="flex items-center gap-2 text-sm">
          <span className="inline-flex size-7 items-center justify-center rounded-full bg-amber-500/10 text-amber-700">
            <HourglassIcon aria-hidden className="size-4" />
          </span>
          <span>
            <span className="font-semibold">Waiting for review.</span>{" "}
            <span className="text-muted-foreground">An owner or a legal reviewer approves it, asks for changes or rejects it.</span>
          </span>
        </p>
      )}
      {review && (
        <div className={cx("flex flex-col gap-2", waiting && "border-t pt-2.5")}>
          {waiting && <p className="text-xs font-medium text-muted-foreground">Last review</p>}
          <Decision review={review} />
          {review.note && (
            <p className="text-sm whitespace-pre-wrap text-foreground" dir="auto">
              {review.note}
            </p>
          )}
          {!!review.clause_requests?.length && (
            <ul className="flex flex-col gap-1.5">
              {review.clause_requests.map((r) => (
                <li key={r.clause_id}>
                  <button
                    type="button"
                    onClick={() => onShowClause(r.clause_id)}
                    className="flex w-full flex-col gap-0.5 rounded-lg border border-orange-200 bg-orange-500/5 px-3 py-2 text-start text-sm transition-colors hover:bg-orange-500/10 focus-visible:ring-2 focus-visible:ring-orange-700/60 focus-visible:outline-none"
                  >
                    <span className="font-semibold text-orange-700" dir="auto">
                      {r.heading || "Clause"}
                    </span>
                    <span className="whitespace-pre-wrap text-foreground" dir="auto">
                      {r.note}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Decision({ review }: { review: ContractReview }) {
  const d = DECISION[review.decision];
  const DecisionIcon = d.icon;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", d.tone)}>
        <DecisionIcon aria-hidden weight="fill" className="size-3.5" />
        {d.label}
      </span>
      <span>
        by <span className="font-semibold">{review.reviewer_name}</span>{" "}
        <span className="text-muted-foreground">({ROLE[review.reviewer_role]})</span>
      </span>
      <time dateTime={review.decided_at} className="text-xs text-muted-foreground">
        {format(new Date(review.decided_at), "d MMM yyyy, HH:mm")}
      </time>
    </p>
  );
}
