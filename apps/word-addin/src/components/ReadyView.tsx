import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CaretDownIcon,
  CheckIcon,
  CircleNotchIcon,
  FileTextIcon,
  ShieldCheckIcon,
  SparkleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { extractErrorMessage } from "@/actions/api";
import { useAiActionsDisabled } from "@/actions/health";
import { policyActions, PolicyStatus, type Policy } from "@/actions/policies";
import { Button, Chip, IslandCard, SectionLabel } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface ReadyViewProps {
  isWordHost: boolean;
  documentTitle: string;
  previewText: string;
  onPreviewTextChange: (value: string) => void;
  selectedPolicyIds: string[];
  onSelectedPolicyIdsChange: (ids: string[]) => void;
  isStarting: boolean;
  onAnalyze: () => void;
}

export function ReadyView({
  isWordHost,
  documentTitle,
  previewText,
  onPreviewTextChange,
  selectedPolicyIds,
  onSelectedPolicyIdsChange,
  isStarting,
  onAnalyze,
}: ReadyViewProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const { disabled: aiDisabled, reason: aiDisabledReason } = useAiActionsDisabled();

  const {
    data: policies,
    isLoading: policiesLoading,
    error: policiesError,
    refetch: refetchPolicies,
  } = useQuery({
    queryKey: ["policies", "active"],
    queryFn: () => policyActions.listPolicies({ status: PolicyStatus.ACTIVE }),
  });

  const orgPolicies = (policies ?? []).filter((p) => !p.shared);
  const seedPolicies = (policies ?? []).filter((p) => p.shared);
  const isDefaultAuto = selectedPolicyIds.length === 0;

  const togglePolicy = (id: string) => {
    if (selectedPolicyIds.includes(id)) {
      onSelectedPolicyIdsChange(selectedPolicyIds.filter((item) => item !== id));
    } else {
      onSelectedPolicyIdsChange([...selectedPolicyIds, id]);
    }
  };

  const analyzeBlocked = isStarting || aiDisabled || (!isWordHost && !previewText.trim());
  const disabledReason = aiDisabled
    ? aiDisabledReason
    : !isWordHost && !previewText.trim()
      ? "Paste contract text below to run a real analysis outside Word."
      : undefined;

  return (
    <div className="space-y-3 p-3">
      {!isWordHost && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] leading-snug text-blue-900">
          <strong>Outside Word preview.</strong> Open via <code className="font-mono">manifest.xml</code> in Word to
          read the active <code className="font-mono">.docx</code> and apply Track Changes.
        </div>
      )}

      <IslandCard className="space-y-2.5">
        <SectionLabel>Active document</SectionLabel>
        <div className="flex items-start gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-700">
            <FileTextIcon className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground" dir="auto" title={documentTitle}>
              {documentTitle}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {isWordHost
                ? "Ready to extract clauses and check Algerian compliance"
                : "Browser preview connected to real Derham backend"}
            </p>
          </div>
        </div>

        {!isWordHost && (
          <div className="space-y-1 pt-1">
            <label htmlFor="preview-contract-text" className="block text-[11px] font-medium text-muted-foreground">
              Contract text (FR / AR / EN)
            </label>
            <textarea
              id="preview-contract-text"
              rows={5}
              value={previewText}
              onChange={(e) => onPreviewTextChange(e.target.value)}
              dir="auto"
              placeholder="Paste contract clauses here to test real extraction, findings, and AI chat..."
              className="w-full resize-y rounded-xl border border-input bg-white p-2.5 text-xs leading-relaxed outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
            />
          </div>
        )}
      </IslandCard>

      <IslandCard className="space-y-2.5">
        <SectionLabel
          right={
            !isDefaultAuto && (
              <button
                type="button"
                onClick={() => onSelectedPolicyIdsChange([])}
                className="text-[11px] font-medium text-orange-700 hover:underline"
              >
                Reset to default
              </button>
            )
          }
        >
          Policy set
        </SectionLabel>

        <button
          type="button"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50/80 px-2.5 py-2 text-left transition hover:bg-neutral-100"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <ShieldCheckIcon className="size-3.5 shrink-0 text-orange-700" />
              <span className="truncate">
                {isDefaultAuto
                  ? "Organization default (auto)"
                  : `${selectedPolicyIds.length} polic${selectedPolicyIds.length === 1 ? "y" : "ies"} selected`}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {isDefaultAuto
                ? orgPolicies.length > 0
                  ? `${orgPolicies.length} active org polic${orgPolicies.length === 1 ? "y" : "ies"}`
                  : `${seedPolicies.length || 13} Algerian law seed policies`
                : "Custom selection"}
            </p>
          </div>
          <CaretDownIcon
            className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", pickerOpen && "rotate-180")}
          />
        </button>

        {pickerOpen && (
          <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2">
            {policiesLoading && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                <CircleNotchIcon className="size-3.5 animate-spin" />
                Loading policies…
              </div>
            )}

            {policiesError && (
              <div className="space-y-1.5 p-1 text-xs text-red-700">
                <div className="flex items-center gap-1.5">
                  <WarningCircleIcon className="size-3.5 shrink-0" />
                  <span>{extractErrorMessage(policiesError)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => refetchPolicies()}
                  className="font-medium text-orange-700 hover:underline"
                >
                  Retry
                </button>
              </div>
            )}

            {!policiesLoading && !policiesError && (
              <>
                <PolicyGroup
                  label="Organization"
                  policies={orgPolicies}
                  selectedIds={selectedPolicyIds}
                  onToggle={togglePolicy}
                  emptyHint="No active org policies yet — Algerian seeds apply automatically."
                />
                <PolicyGroup
                  label="Algerian Law Library"
                  policies={seedPolicies}
                  selectedIds={selectedPolicyIds}
                  onToggle={togglePolicy}
                />
              </>
            )}
          </div>
        )}
      </IslandCard>

      <Button
        onClick={onAnalyze}
        disabled={analyzeBlocked}
        disabledReason={disabledReason}
        className="w-full"
      >
        {isStarting ? (
          <>
            <CircleNotchIcon className="size-4 animate-spin" />
            Starting analysis…
          </>
        ) : (
          <>
            <SparkleIcon weight="fill" className="size-4" />
            Analyze Contract
          </>
        )}
      </Button>

      <p className="px-1 text-center text-[11px] leading-relaxed text-muted-foreground">
        Supports French, Arabic, and English contracts governed by Algerian law.
      </p>
    </div>
  );
}

function PolicyGroup({
  label,
  policies,
  selectedIds,
  onToggle,
  emptyHint,
}: {
  label: string;
  policies: Policy[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  emptyHint?: string;
}) {
  return (
    <div className="space-y-1">
      <div className="px-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{label}</div>
      {policies.length === 0 && emptyHint ? (
        <p className="px-1 py-1 text-[11px] text-muted-foreground">{emptyHint}</p>
      ) : (
        policies.map((p) => {
          const checked = selectedIds.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onToggle(p.id)}
              className={cn(
                "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                checked ? "bg-orange-50/70" : "hover:bg-neutral-50"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                  checked
                    ? "border-orange-500 bg-orange-500 text-white"
                    : "border-neutral-300 bg-white"
                )}
              >
                {checked && <CheckIcon weight="bold" className="size-2.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-foreground">{p.name}</div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  <Chip color="gray" className="px-1.5 py-0 text-[10px]">
                    {p.policy_type}
                  </Chip>
                  <Chip color="gray" className="px-1.5 py-0 text-[10px]">
                    {p.country}
                  </Chip>
                </div>
              </div>
            </button>
          );
        })
      )}
    </div>
  );
}
