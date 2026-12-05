import {
  ArrowSquareOutIcon,
  ChatCircleTextIcon,
  ShieldCheckIcon,
  SignOutIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { WEB_APP_URL } from "@/actions/api";
import type { User } from "@/actions/auth";
import type { LlmHealthResponse } from "@/actions/health";
import { cn } from "@/lib/utils";

export type PanelTab = "review" | "chat";

interface HeaderProps {
  user: User;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  contractId: string | null;
  health?: LlmHealthResponse;
  onLogout: () => void;
}

export function Header({
  user,
  activeTab,
  onTabChange,
  contractId,
  health,
  onLogout,
}: HeaderProps) {
  const llmDown = health ? !health.llm.reachable : false;
  const hermesDown = health ? !health.hermes.reachable : false;
  const anyAiDown = llmDown || hermesDown;

  return (
    <header className="sticky top-0 z-20 border-b border-neutral-200/80 bg-white/95 px-3 pt-2.5 pb-2 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <img src="/logo-square.svg" alt="Derham" className="size-6 shrink-0" />
          <div className="min-w-0">
            <div className="font-title text-sm font-bold leading-tight text-foreground">Derham</div>
            <div className="truncate text-[11px] text-muted-foreground">{user.email}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {contractId && (
            <a
              href={`${WEB_APP_URL}/contracts/${contractId}`}
              target="_blank"
              rel="noreferrer"
              title="Open contract in Derham Web (approvals, e-signature, full history)"
              className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground"
            >
              <ArrowSquareOutIcon className="size-4" />
            </a>
          )}
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground"
          >
            <SignOutIcon className="size-4" />
          </button>
        </div>
      </div>

      {anyAiDown && (
        <div
          role="status"
          className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900"
        >
          <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0 text-amber-700" />
          <span>
            {health?.llm.error || health?.hermes.error || "AI engine is currently unreachable."}
          </span>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Add-in sections"
        className="mt-2 grid grid-cols-2 gap-1 rounded-full bg-neutral-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "review"}
          onClick={() => onTabChange("review")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-all",
            activeTab === "review"
              ? "bg-white text-foreground shadow-2xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <ShieldCheckIcon className="size-3.5" />
          Review
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "chat"}
          onClick={() => onTabChange("chat")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-all",
            activeTab === "chat"
              ? "bg-white text-foreground shadow-2xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <ChatCircleTextIcon className="size-3.5" />
          AI Chat
        </button>
      </div>
    </header>
  );
}
