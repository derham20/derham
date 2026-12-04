import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowsClockwiseIcon,
  ChatCircleTextIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  CircleNotchIcon,
  DownloadSimpleIcon,
  ListChecksIcon,
  PencilSimpleIcon,
  ProhibitIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  SignatureIcon,
  WarningCircleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Chip } from "@/components/base/badges/chip";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import PolicySelector from "@/components/upload/policy-selector";
import { SignaturePad } from "@/components/contracts/signature-pad";
import { ContractAccess } from "@/components/contracts/contract-access";
import {
  contractActions,
  ContractStatus,
  Severity,
  type ContractDocument,
  type StageState,
  type StageStatusValue,
} from "@/actions/contracts";
import { useTreatmentStatus, useUpdateContractStatus, contractKeys } from "@/actions/hooks/use-contracts";
import { organizationsActions } from "@/actions/organizations";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { extractErrorMessage } from "@/actions/api";
import { getStatusLabel, STATUS_CHIP } from "@/lib/contract-status";
import { cx } from "@/utils/cx";

// One bar for everything you can do with the contract: its status, the
// pipeline stages while it isn't fully treated, ONE main action picked from
// where the contract stands, and the secondary actions. Unavailable actions
// stay visible, disabled with the reason (PRD FR-UI-05).

const STAGE_PILL: Record<StageStatusValue, { label: string; className: string; icon: Icon }> = {
  pending: { label: "Not started", className: "bg-gray-500/10 text-gray-700", icon: CircleDashedIcon },
  running: { label: "Running", className: "bg-blue-500/10 text-blue-700", icon: CircleNotchIcon },
  done: { label: "Done", className: "bg-green-500/10 text-green-700", icon: CheckCircleIcon },
  failed: { label: "Stopped", className: "bg-orange-500/10 text-orange-700", icon: WarningCircleIcon },
  stale: { label: "Needs re-run", className: "bg-amber-500/10 text-amber-700", icon: ArrowsClockwiseIcon },
};

function StagePill({ label, stage }: { label: string; stage: StageState }) {
  const pill = STAGE_PILL[stage.status];
  const PillIcon = pill.icon;
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", pill.className)}>
      <PillIcon aria-hidden className={cx("size-3.5", stage.status === "running" && "animate-spin")} />
      {label}: {pill.label}
    </span>
  );
}

// Mirrors the backend's _ALLOWED_STATUS_TRANSITIONS (app/api/contract.py).
const ALLOWED_FROM: Record<ContractStatus, ContractStatus[]> = {
  [ContractStatus.DRAFT]: [ContractStatus.UNDER_REVIEW],
  [ContractStatus.UNDER_REVIEW]: [ContractStatus.APPROVED, ContractStatus.REJECTED],
  [ContractStatus.APPROVED]: [ContractStatus.SIGNED],
  [ContractStatus.REJECTED]: [ContractStatus.UNDER_REVIEW],
  [ContractStatus.PROCESSING_FAILED]: [],
  [ContractStatus.SIGNED]: [],
};

const STATUS_ACTION: Partial<Record<ContractStatus, { label: string; done: string; icon: Icon; requiresAdmin?: boolean }>> = {
  [ContractStatus.UNDER_REVIEW]: { label: "Submit for review", done: "Submitted for review", icon: ListChecksIcon },
  [ContractStatus.APPROVED]: { label: "Approve", done: "Contract approved", icon: SealCheckIcon, requiresAdmin: true },
  [ContractStatus.REJECTED]: { label: "Reject", done: "Contract rejected", icon: ProhibitIcon },
  [ContractStatus.SIGNED]: { label: "Sign", done: "Contract signed", icon: SignatureIcon },
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

interface Action {
  key: string;
  label: string;
  icon: Icon;
  onClick: () => void;
  disabledReason?: string;
  pending?: boolean;
}

interface ContractActionBarProps {
  contractId: string;
  contract: ContractDocument;
  onEdit: () => void;
}

export function ContractActionBar({ contractId, contract, onEdit }: ContractActionBarProps) {
  const queryClient = useQueryClient();
  const [runningStage, setRunningStage] = useState<"extract" | "select-policies" | "compliance" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [signingOpen, setSigningOpen] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const { data: treatment, isLoading } = useTreatmentStatus(contractId);
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const { data: currentUser } = useQuery(currentUserQueryOptions);
  const updateStatusMutation = useUpdateContractStatus();
  const { confirm, confirmDialog } = useConfirm({
    title: "Change contract status?",
    description: "This is recorded in the contract's activity log.",
  });

  const isAdmin = org?.role === "owner";
  const canEdit = !!org;
  const invalidateContract = () => queryClient.invalidateQueries({ queryKey: contractKeys.detail(contractId) });

  const runExtraction = async () => {
    setActionError(null);
    setRunningStage("extract");
    try {
      // The contract's active_job takes over the page with live progress on refetch.
      await contractActions.startExtraction(contractId);
      invalidateContract();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setRunningStage(null);
    }
  };

  const runCompliance = async (policyIds: string[]) => {
    setActionError(null);
    setRunningStage("compliance");
    try {
      await contractActions.startComplianceCheck(contractId, policyIds);
      invalidateContract();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setRunningStage(null);
    }
  };

  const changeStatus = async (target: ContractStatus) => {
    const meta = STATUS_ACTION[target]!;
    // FR-SIGN-01: signing needs a captured signature, not a bare confirm.
    if (target === ContractStatus.SIGNED) {
      setSignatureDataUrl(null);
      setSigningOpen(true);
      return;
    }
    // Warn, don't block: approving with open critical/high findings is the
    // admin's call, but they see what they're approving over.
    const serious = (contract.findings ?? contract.risks ?? []).filter(
      (f) => {
        const s = f.severity.toLowerCase();
        return s === Severity.CRITICAL || s === Severity.HIGH;
      }
    );
    const warning: ReactNode =
      target === ContractStatus.APPROVED && serious.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p>
            The compliance check flagged {serious.length} critical or high finding{serious.length === 1 ? "" : "s"}{" "}
            on this contract:
          </p>
          <ul className="list-disc pl-5 text-foreground">
            {serious.slice(0, 5).map((f) => (
              <li key={f.finding_id}>{f.title}</li>
            ))}
            {serious.length > 5 && <li>and {serious.length - 5} more</li>}
          </ul>
          <p>Approve anyway? This is recorded in the activity log.</p>
        </div>
      ) : undefined;
    const ok = await confirm({
      title: `${meta.label}?`,
      description: warning,
      confirmLabel: warning ? "Approve anyway" : meta.label,
      destructive: target === ContractStatus.REJECTED,
    });
    if (!ok) return;
    updateStatusMutation.mutate(
      { id: contractId, status: target, expected_version: contract.version },
      { onSuccess: () => toast.success(meta.done) }
    );
  };

  const handleSign = () => {
    if (!signatureDataUrl) return;
    updateStatusMutation.mutate(
      { id: contractId, status: ContractStatus.SIGNED, expected_version: contract.version, signature_image: signatureDataUrl },
      {
        onSuccess: () => {
          toast.success("Contract signed");
          setSigningOpen(false);
        },
      }
    );
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const blob = await contractActions.exportPdf(contractId);
      downloadBlob(blob, `${contract.file_name}.pdf`);
    } catch (err) {
      toast.error(extractErrorMessage(err) || "Export failed");
    } finally {
      setExporting(false);
    }
  };

  if (isLoading || !treatment) {
    return <Skeleton className="h-[72px] rounded-2xl" />;
  }

  const roleReason = (requiresAdmin?: boolean) =>
    requiresAdmin
      ? isAdmin
        ? undefined
        : "Approving requires the Owner role"
      : canEdit
        ? undefined
        : "Join an organisation first";

  // Status transitions the backend allows from here.
  const statusActions: Action[] = (ALLOWED_FROM[contract.status] ?? []).map((target) => {
    const meta = STATUS_ACTION[target]!;
    return {
      key: target,
      label: contract.status === ContractStatus.REJECTED && target === ContractStatus.UNDER_REVIEW ? "Resubmit for review" : meta.label,
      icon: meta.icon,
      onClick: () => changeStatus(target),
      disabledReason: roleReason(meta.requiresAdmin),
      pending: updateStatusMutation.isPending && updateStatusMutation.variables?.status === target,
    };
  });

  // Pipeline step still to run, if any: that's the main action until done.
  const next = treatment.next_action;
  const hasClauses = !!contract.clauses?.length;
  let pipelineAction: Action | null = null;
  if (next === "extract_clauses" || next === "retry_extraction") {
    pipelineAction = {
      key: "extract",
      label: next === "retry_extraction" ? "Resume extraction" : "Extract clauses",
      icon: ArrowsClockwiseIcon,
      onClick: runExtraction,
      disabledReason: roleReason(),
      pending: runningStage === "extract",
    };
  } else if ((next === "compliance_check" || next === "retry_compliance") && runningStage !== "select-policies") {
    pipelineAction = {
      key: "compliance",
      label: next === "retry_compliance" ? "Resume compliance check" : "Run compliance check",
      icon: ShieldCheckIcon,
      onClick: () => setRunningStage("select-policies"),
      disabledReason: !hasClauses ? "No clauses to check" : roleReason(),
      pending: runningStage === "compliance",
    };
  }

  const exportAction: Action = {
    key: "export",
    label: "Export PDF",
    icon: DownloadSimpleIcon,
    onClick: handleExportPdf,
    pending: exporting,
  };

  // Main action: the pipeline step, else moving the status forward (approve
  // over reject), else exporting a signed contract.
  const forward = statusActions.find((a) => a.key !== ContractStatus.REJECTED);
  const primary = pipelineAction ?? forward ?? exportAction;
  const secondary = [...statusActions, exportAction].filter((a) => a !== primary);

  return (
    <section aria-label="Contract actions" className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-island">
      {confirmDialog}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Chip color={STATUS_CHIP[contract.status] ?? "gray"}>{getStatusLabel(contract.status)}</Chip>
          {!treatment.treated && (
            <>
              <StagePill label="Extraction" stage={treatment.extraction} />
              <StagePill label="Compliance" stage={treatment.compliance} />
            </>
          )}
          {(treatment.extraction.status === "failed" || treatment.compliance.status === "failed") && (
            <span className="text-sm text-muted-foreground">
              {treatment.extraction.status === "failed" ? treatment.extraction.error : treatment.compliance.error}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ContractAccess contract={contract} />
          <Button variant="ghost" size="sm" asChild>
            <Link to="/ai-chat" search={{ contract: contractId }}>
              <ChatCircleTextIcon aria-hidden className="size-4" />
              Ask AI
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onEdit}
            disabled={!canEdit}
            title={canEdit ? undefined : "Join an organisation first"}
          >
            <PencilSimpleIcon aria-hidden className="size-4" />
            Edit
          </Button>
          {secondary.map((a) => (
            <ActionButton key={a.key} action={a} variant="outline" busy={updateStatusMutation.isPending} />
          ))}
          <ActionButton action={primary} variant="default" busy={updateStatusMutation.isPending} />
        </div>
      </div>

      {runningStage === "select-policies" && (
        <div className="flex flex-col gap-3 border-t pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Choose the policies to check this contract against</p>
            <Button variant="ghost" size="sm" onClick={() => setRunningStage(null)}>
              Cancel
            </Button>
          </div>
          <PolicySelector onContinue={runCompliance} />
        </div>
      )}

      {actionError && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          <WarningCircleIcon aria-hidden className="size-4 shrink-0" />
          {actionError}
        </div>
      )}

      <Dialog open={signingOpen} onOpenChange={setSigningOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign this contract</DialogTitle>
          </DialogHeader>
          <SignaturePad defaultName={currentUser?.full_name || ""} onChange={setSignatureDataUrl} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setSigningOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSign} disabled={!signatureDataUrl || updateStatusMutation.isPending}>
              {updateStatusMutation.isPending ? "Signing…" : "Sign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ActionButton({ action, variant, busy }: { action: Action; variant: "default" | "outline"; busy: boolean }) {
  const ActionIcon = action.icon;
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={action.onClick}
      disabled={!!action.disabledReason || action.pending || busy}
      title={action.disabledReason}
    >
      {action.pending ? (
        <CircleNotchIcon aria-hidden className="size-4 animate-spin" />
      ) : (
        <ActionIcon aria-hidden className="size-4" />
      )}
      {action.label}
    </Button>
  );
}
