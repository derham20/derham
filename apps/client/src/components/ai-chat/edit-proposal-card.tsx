import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  CircleNotchIcon,
  NotePencilIcon,
  SparkleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/actions/api";
import { copilotActions, type EditProposal } from "@/actions/copilot";
import { contractKeys } from "@/actions/hooks/use-contracts";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useCopilot } from "@/stores/copilot";

type Part = { text: string; op: "same" | "del" | "add" };

/** Word-level difference between two passages (LCS): what goes, what comes, what stays. */
export function wordDiff(before: string, after: string): Part[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  if (a.length * b.length > 250_000) return [{ text: before, op: "del" }, { text: after, op: "add" }];
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Part[] = [];
  const push = (text: string, op: Part["op"]) => {
    const last = out.at(-1);
    if (last && last.op === op) last.text += text;
    else out.push({ text, op });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) push(a[i++], "same"), j++;
    else if (dp[i + 1][j] >= dp[i][j + 1]) push(a[i++], "del");
    else push(b[j++], "add");
  }
  while (i < a.length) push(a[i++], "del");
  while (j < b.length) push(b[j++], "add");
  return out;
}

const KIND_LABEL = { replace: "Suggested edit", insert: "Suggested addition", delete: "Suggested removal" } as const;

/**
 * FR-AI-13: one edit the assistant proposed. Accept and the assistant types it into the document beside the chat
 * (watch it appear); it is saved as a version by you. Reword it first if you like; reject it; undo it after.
 */
export function EditProposalCard({ proposal, onChange }: { proposal: EditProposal; onChange: (p: EditProposal) => void }) {
  const queryClient = useQueryClient();
  const setFocus = useCopilot((s) => s.setFocus);
  const setTyping = useCopilot((s) => s.setTyping);
  const flashApplied = useCopilot((s) => s.flashApplied);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(proposal.new_text);
  const [busy, setBusy] = useState<"accept" | "reject" | "undo" | null>(null);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: contractKeys.all });
  const run = async (action: "accept" | "reject" | "undo") => {
    setBusy(action);
    if (action !== "reject") setTyping(proposal.id);
    try {
      const reworded = editing && draft.trim() !== proposal.new_text.trim() ? draft.trim() : undefined;
      const next =
        action === "accept"
          ? await copilotActions.accept(proposal.contract_id, proposal.id, reworded)
          : action === "reject"
            ? await copilotActions.reject(proposal.contract_id, proposal.id)
            : await copilotActions.undo(proposal.contract_id, proposal.id);
      onChange(next);
      setEditing(false);
      if (action === "accept" && next.applied_text) flashApplied(proposal.id, next.applied_text);
      if (action === "undo" && proposal.kind === "replace") flashApplied(proposal.id, proposal.target);
      if (action !== "reject") refresh();
    } catch (err) {
      const message = extractErrorMessage(err);
      toast.error(message);
      if (/changed since/i.test(message)) onChange({ ...proposal, status: "stale" });
    } finally {
      setBusy(null);
      setTyping(null);
    }
  };

  const shown = proposal.status === "accepted" || proposal.status === "undone" ? proposal.applied_text ?? proposal.new_text : editing ? draft : proposal.new_text;
  const pending = proposal.status === "pending";

  return (
    <div
      className={cn("flex flex-col gap-3 rounded-lg border bg-card p-3 text-sm transition-colors",
        pending ? "border-orange-500/30" : "border-border opacity-90")}
      onMouseEnter={() => pending && setFocus(proposal.id)}
      onMouseLeave={() => setFocus(null)}
      onFocus={() => pending && setFocus(proposal.id)}
      onBlur={() => setFocus(null)}
    >
      <div className="flex items-center gap-2">
        <SparkleIcon weight="fill" className="size-4 text-orange-700" />
        <span className="font-medium">{KIND_LABEL[proposal.kind]}</span>
        {proposal.contract_name && <span className="truncate text-xs text-muted-foreground">in {proposal.contract_name}</span>}
        <span className="ms-auto"><StatusChip proposal={proposal} typing={busy === "accept" || busy === "undo"} /></span>
      </div>

      <div dir="auto" className="rounded-md bg-muted/40 px-3 py-2 leading-relaxed whitespace-pre-wrap">
        {proposal.kind === "replace" &&
          wordDiff(proposal.target, shown).map((part, i, all) => (
            <span key={i} className={cn(part.op === "del" && "bg-red-500/10 text-red-700 line-through",
              part.op === "add" && "bg-green-500/15 text-green-800",
              // a removed word right before an added one: a gap, so they don't read as one word
              part.op === "del" && all[i + 1]?.op === "add" && "me-1")}>{part.text}</span>
          ))}
        {proposal.kind === "insert" && (
          <>
            <span className="text-muted-foreground">After “{proposal.target.length > 90 ? `…${proposal.target.slice(-90)}` : proposal.target}”</span>
            <span className="mt-1 block bg-green-500/15 text-green-800">{shown}</span>
          </>
        )}
        {proposal.kind === "delete" && <span className="bg-red-500/10 text-red-700 line-through">{proposal.target}</span>}
      </div>

      {editing && (
        <Textarea dir="auto" value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} aria-label="Your wording of the edit" />
      )}
      {proposal.rationale && <p className="text-xs text-muted-foreground text-pretty">{proposal.rationale}</p>}

      {pending && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => run("accept")} disabled={!!busy || (editing && !draft.trim() && proposal.kind !== "delete")}>
            {busy === "accept" ? <CircleNotchIcon className="animate-spin" /> : <CheckIcon />}
            {busy === "accept" ? "Typing it in…" : editing ? "Accept my wording" : "Accept"}
          </Button>
          {proposal.kind !== "delete" && !editing && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)} disabled={!!busy}>
              <NotePencilIcon />
              Edit
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => run("reject")} disabled={!!busy}>
            <XIcon />
            Reject
          </Button>
        </div>
      )}
      {proposal.status === "accepted" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Saved as version {proposal.applied_version}.</span>
          {proposal.kind !== "delete" && (
            <Button size="sm" variant="ghost" onClick={() => run("undo")} disabled={!!busy}>
              {busy === "undo" ? <CircleNotchIcon className="animate-spin" /> : <ArrowCounterClockwiseIcon />}
              Undo
            </Button>
          )}
        </div>
      )}
      {proposal.status === "stale" && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <WarningCircleIcon className="size-3.5" />
          The contract changed since this was suggested. Ask again for a fresh one.
        </p>
      )}
    </div>
  );
}

function StatusChip({ proposal, typing }: { proposal: EditProposal; typing: boolean }) {
  if (typing) return <Chip color="orange">Typing…</Chip>;
  switch (proposal.status) {
    case "accepted":
      return <Chip color="lime">Applied</Chip>;
    case "rejected":
      return <Chip color="soft">Rejected</Chip>;
    case "stale":
      return <Chip color="yellow">Out of date</Chip>;
    case "undone":
      return <Chip color="soft">Undone</Chip>;
    default:
      return <Chip color="orange">Waiting for you</Chip>;
  }
}
