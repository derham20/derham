import { ShieldCheckIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// No backend for 2FA yet: disabled with a reason, never a dead button (FR-UI-05).
export function TwoFactorAuth() {
  return (
    <div className="p-6 border rounded-xl shadow-island bg-card">
      <div className="flex items-center gap-3 mb-6">
        <ShieldCheckIcon className="size-5" />
        <h3 className="text-lg font-semibold">Two-factor authentication</h3>
      </div>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground text-pretty">
          Add a second step to signing in, with a code from an authenticator app.
        </p>
        <Tooltip>
          <TooltipTrigger asChild>
            {/* A disabled button gets no pointer events, so the span carries the tooltip. */}
            <span tabIndex={0} className="shrink-0 rounded-full">
              <Button variant="outline" disabled>
                Enable 2FA
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>Two-factor authentication isn't available yet.</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
