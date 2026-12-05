import { CheckCircleIcon, CircleNotchIcon, MagnifyingGlassIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { IslandCard, ProgressBar } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface ProcessingViewProps {
  documentTitle: string;
  stage: "extract_clauses" | "compliance_check";
  progress: number;
  stageMessage: string | null;
}

export function ProcessingView({ documentTitle, stage, progress, stageMessage }: ProcessingViewProps) {
  const isExtractionDone = stage === "compliance_check";
  const overallProgress =
    stage === "extract_clauses" ? Math.round(progress * 0.45) : Math.round(45 + progress * 0.55);

  return (
    <div className="space-y-3 p-3">
      <IslandCard className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-wide text-orange-700 uppercase">Analyzing contract</div>
            <h2 className="mt-0.5 truncate text-sm font-semibold text-foreground" dir="auto">
              {documentTitle}
            </h2>
          </div>
          <span className="shrink-0 font-title text-sm font-bold text-foreground tabular-nums">
            {overallProgress}%
          </span>
        </div>

        <ProgressBar value={overallProgress} />

        <p className="text-xs text-muted-foreground">
          {stageMessage || (stage === "extract_clauses" ? "Extracting contract clauses…" : "Checking compliance…")}
        </p>

        <div className="space-y-2 border-t border-neutral-100 pt-2.5">
          <StageRow
            icon={MagnifyingGlassIcon}
            title="1. Clause extraction"
            subtitle="Splitting articles and detecting structure"
            state={isExtractionDone ? "done" : "running"}
          />
          <StageRow
            icon={ShieldCheckIcon}
            title="2. Policy & Algerian law check"
            subtitle="Evaluating compliance findings and severity"
            state={isExtractionDone ? "running" : "pending"}
          />
        </div>
      </IslandCard>
    </div>
  );
}

function StageRow({
  icon: Icon,
  title,
  subtitle,
  state,
}: {
  icon: typeof MagnifyingGlassIcon;
  title: string;
  subtitle: string;
  state: "pending" | "running" | "done";
}) {
  return (
    <div className="flex items-start gap-2.5">
      <div
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
          state === "done"
            ? "bg-green-500/10 text-green-700"
            : state === "running"
              ? "bg-orange-500/10 text-orange-700"
              : "bg-neutral-100 text-neutral-400"
        )}
      >
        {state === "done" ? (
          <CheckCircleIcon weight="fill" className="size-4" />
        ) : state === "running" ? (
          <CircleNotchIcon className="size-3.5 animate-spin" />
        ) : (
          <Icon className="size-3.5" />
        )}
      </div>
      <div className="min-w-0">
        <div
          className={cn(
            "text-xs font-medium",
            state === "pending" ? "text-muted-foreground" : "text-foreground"
          )}
        >
          {title}
        </div>
        <div className="text-[11px] text-muted-foreground">{subtitle}</div>
      </div>
    </div>
  );
}
