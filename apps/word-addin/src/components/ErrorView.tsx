import { ArrowsClockwiseIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Button, IslandCard } from "@/components/ui/primitives";

interface ErrorViewProps {
  title?: string;
  message: string;
  retrying?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onRetry: () => void;
  onReset?: () => void;
}

export function ErrorView({
  title = "Analysis failed",
  message,
  retrying,
  disabled,
  disabledReason,
  onRetry,
  onReset,
}: ErrorViewProps) {
  return (
    <div className="space-y-3 p-3">
      <IslandCard className="space-y-3 border-red-200/80">
        <div className="flex items-start gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-700">
            <WarningCircleIcon weight="fill" className="size-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-foreground">{title}</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">{message}</p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Button
            onClick={onRetry}
            disabled={retrying || disabled}
            disabledReason={disabledReason}
            className="w-full"
          >
            <ArrowsClockwiseIcon className="size-4" />
            {retrying ? "Retrying…" : "Retry"}
          </Button>
          {onReset && (
            <Button variant="outline" size="sm" onClick={onReset} className="w-full">
              Back to setup
            </Button>
          )}
        </div>
      </IslandCard>
    </div>
  );
}
