import { useState } from "react";
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  SparkleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import type { Clause, ClauseRegenerationResult, ComplianceFinding } from "@/actions/contracts";
import { useAiActionsDisabled } from "@/actions/health";
import { Button, Chip, IslandCard, SectionLabel } from "@/components/ui/primitives";

interface RewritePreviewProps {
  clause: Clause;
  finding: ComplianceFinding;
  allFindings: ComplianceFinding[];
  proposal: ClauseRegenerationResult;
  isWordHost: boolean;
  isApplying: boolean;
  isRegenerating: boolean;
  applyError: string | null;
  onBack: () => void;
  onRegenerateAgain: () => void;
  onApplyTrackChanges: (newText: string) => void;
}

export function RewritePreview({
  clause,
  finding,
  allFindings,
  proposal,
  isWordHost,
  isApplying,
  isRegenerating,
  applyError,
  onBack,
  onRegenerateAgain,
  onApplyTrackChanges,
}: RewritePreviewProps) {
  const [editedText, setEditedText] = useState(proposal.text);
  const { disabled: aiDisabled, reason: aiDisabledReason } = useAiActionsDisabled();

  const originalText = clause.text || clause.content || "";
  const addressedFindings = allFindings.filter((f) => proposal.addressed_finding_ids.includes(f.finding_id));

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" />
          Back to findings
        </button>
        <Chip color="orange">
          <SparkleIcon className="size-3" />
          AI Rewrite
        </Chip>
      </div>

      <IslandCard className="space-y-2.5">
        <div>
          <SectionLabel>Clause</SectionLabel>
          <h2 className="mt-1 text-xs font-semibold text-foreground" dir="auto">
            {clause.heading || finding.title}
          </h2>
        </div>

        <div className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">Current text</span>
          <div
            dir="auto"
            className="max-h-28 overflow-y-auto rounded-xl border border-neutral-200 bg-neutral-50 p-2 text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground"
          >
            {originalText}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-orange-800">Proposed revision</span>
            <button
              type="button"
              onClick={onRegenerateAgain}
              disabled={isRegenerating || aiDisabled}
              title={aiDisabled ? aiDisabledReason : "Generate another wording"}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 hover:underline disabled:text-muted-foreground"
            >
              <ArrowsClockwiseIcon className={isRegenerating ? "size-3 animate-spin" : "size-3"} />
              {isRegenerating ? "Drafting…" : "Try another"}
            </button>
          </div>
          <textarea
            aria-label="Proposed clause revision"
            rows={6}
            value={editedText}
            onChange={(e) => setEditedText(e.target.value)}
            dir="auto"
            className="w-full resize-y rounded-xl border border-orange-200 bg-orange-50/40 p-2.5 text-xs leading-relaxed text-foreground outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
          />
        </div>

        <div className="space-y-1 border-t border-neutral-100 pt-2">
          <span className="text-[11px] font-semibold text-foreground">Why this fix works</span>
          <p className="text-xs leading-relaxed text-muted-foreground" dir="auto">
            {proposal.rationale}
          </p>
        </div>

        {addressedFindings.length > 0 && (
          <div className="space-y-1 border-t border-neutral-100 pt-2">
            <span className="text-[11px] font-semibold text-foreground">Findings resolved</span>
            <ul className="space-y-1">
              {addressedFindings.map((f) => (
                <li key={f.finding_id} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                  <CheckCircleIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-green-600" />
                  <span dir="auto">{f.title}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {applyError && (
          <div
            role="alert"
            className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] text-red-700"
          >
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>{applyError}</span>
          </div>
        )}

        <div className="flex flex-col gap-1.5 pt-1">
          <Button
            onClick={() => onApplyTrackChanges(editedText)}
            disabled={!isWordHost || isApplying || !editedText.trim()}
            disabledReason={!isWordHost ? "Open inside Microsoft Word to apply Track Changes." : undefined}
            className="w-full"
          >
            <CheckCircleIcon className="size-4" />
            {isApplying ? "Applying revision…" : "Apply in Track Changes"}
          </Button>
          <Button variant="outline" size="sm" onClick={onBack} disabled={isApplying} className="w-full">
            Discard
          </Button>
        </div>
      </IslandCard>
    </div>
  );
}
