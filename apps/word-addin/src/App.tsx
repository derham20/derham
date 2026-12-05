import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CircleNotchIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { extractErrorMessage, getVersionConflict, onUnauthorized } from "@/actions/api";
import { logout, me, type User } from "@/actions/auth";
import {
  contractActions,
  ContractStatus,
  type AffectedClause,
  type Clause,
  type ClauseRegenerationResult,
  type ComplianceFinding,
  type ContractDocument,
} from "@/actions/contracts";
import { useAiActionsDisabled, useLlmHealth } from "@/actions/health";
import { ChatView } from "@/components/ChatView";
import { ErrorView } from "@/components/ErrorView";
import { Header, type PanelTab } from "@/components/Header";
import { LoginView } from "@/components/LoginView";
import { ProcessingView } from "@/components/ProcessingView";
import { ReadyView } from "@/components/ReadyView";
import { ResultsView } from "@/components/ResultsView";
import { RewritePreview } from "@/components/RewritePreview";
import {
  getDocumentContractId,
  readDocumentTitleOnly,
  readWordDocument,
  replaceClauseInTrackChanges,
  searchAndSelectClause,
  setDocumentContractId,
} from "@/lib/office";

interface ProcessingState {
  stage: "extract_clauses" | "compliance_check";
  progress: number;
  stageMessage: string | null;
}

interface RewriteState {
  clause: Clause;
  finding: ComplianceFinding;
  proposal: ClauseRegenerationResult;
  /** Bumped on every proposal so the editable preview resets even when two wordings start alike. */
  seq: number;
}

export function App({ isWordHost }: { isWordHost: boolean }) {
  const queryClient = useQueryClient();

  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<PanelTab>("review");

  const [docMeta, setDocMeta] = useState<{ title: string; docKey: string }>({
    title: isWordHost ? "Active Word Document" : "Preview Contract",
    docKey: "preview",
  });
  const [previewText, setPreviewText] = useState("");
  const [selectedPolicyIds, setSelectedPolicyIds] = useState<string[]>([]);

  const [contract, setContract] = useState<ContractDocument | null>(null);
  const [loadingContract, setLoadingContract] = useState(false);
  const [processing, setProcessing] = useState<ProcessingState | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  const [rewrite, setRewrite] = useState<RewriteState | null>(null);
  const [regeneratingClauseId, setRegeneratingClauseId] = useState<string | null>(null);
  const [applyingRewrite, setApplyingRewrite] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  // clause_id -> the text now in Word, so a second rewrite of that clause replaces it, not the old wording.
  const [appliedTexts, setAppliedTexts] = useState<Record<string, string>>({});

  const [locatingFindingId, setLocatingFindingId] = useState<string | null>(null);
  const [locateWarning, setLocateWarning] = useState<{ findingId: string; message: string } | null>(null);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);

  const jobAbortRef = useRef<AbortController | null>(null);
  const rewriteSeqRef = useRef(0);

  const { data: health } = useLlmHealth();
  const { disabled: aiDisabled, reason: aiDisabledReason } = useAiActionsDisabled();

  // Verify existing Bearer/cookie session on startup and react to 401s globally.
  useEffect(() => {
    let cancelled = false;
    me()
      .then((u) => {
        if (!cancelled) setUser(u);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false);
      });

    const unsub = onUnauthorized(() => {
      jobAbortRef.current?.abort();
      setUser(null);
      setContract(null);
      setProcessing(null);
      setRewrite(null);
      queryClient.clear();
    });

    return () => {
      cancelled = true;
      unsub();
      jobAbortRef.current?.abort();
    };
  }, [queryClient]);

  // Load Word document title + any bound Derham contract_id once authenticated with an org.
  useEffect(() => {
    if (!user?.org_id) return;
    let cancelled = false;

    const initDocument = async () => {
      const meta = await readDocumentTitleOnly().catch(() => ({
        title: isWordHost ? "Untitled Word Document" : "Preview Contract",
        docKey: "preview",
      }));
      if (cancelled) return;
      setDocMeta(meta);

      const storedContractId = getDocumentContractId(meta.docKey);
      if (!storedContractId) return;

      setLoadingContract(true);
      try {
        const existing = await contractActions.getContract(storedContractId);
        if (cancelled) return;
        setContract(existing);
        if (existing.active_job) {
          void resumeActiveJob(existing);
        } else if (existing.status === ContractStatus.PROCESSING_FAILED) {
          setPipelineError(
            existing.compliance.error || existing.extraction.error || "Previous processing stopped unexpectedly."
          );
        }
      } catch {
        // Contract deleted or belongs to a different organization — unlink cleanly.
        await setDocumentContractId(null, meta.docKey);
      } finally {
        if (!cancelled) setLoadingContract(false);
      }
    };

    void initDocument();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.org_id, isWordHost]);

  const followJob = async (
    jobId: string,
    initialStage: "extract_clauses" | "compliance_check",
    signal: AbortSignal
  ) => {
    setProcessing({ stage: initialStage, progress: 5, stageMessage: null });
    await contractActions.waitForJob(
      jobId,
      (update) => {
        setProcessing({
          stage: update.job_type ?? initialStage,
          progress: update.progress ?? 0,
          stageMessage: update.stage_message,
        });
      },
      signal
    );
  };

  const resumeActiveJob = async (doc: ContractDocument) => {
    if (!doc.active_job) return;
    jobAbortRef.current?.abort();
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setPipelineError(null);

    try {
      await followJob(doc.active_job.job_id, doc.active_job.job_type ?? "extract_clauses", controller.signal);
      let updated = await contractActions.getContract(doc._id);
      if (updated.extraction.status === "done" && updated.compliance.status !== "done" && !updated.active_job) {
        const { job_id } = await contractActions.startComplianceCheck(
          updated._id,
          selectedPolicyIds.length > 0 ? selectedPolicyIds : null
        );
        await followJob(job_id, "compliance_check", controller.signal);
        updated = await contractActions.getContract(doc._id);
      }
      setContract(updated);
      setProcessing(null);
      setAppliedTexts({});
    } catch (err) {
      if (controller.signal.aborted) return;
      setProcessing(null);
      setPipelineError(extractErrorMessage(err));
    }
  };

  const readCurrentInput = async (): Promise<{ title: string; text: string; docKey: string }> => {
    if (isWordHost) {
      const snap = await readWordDocument();
      setDocMeta({ title: snap.title, docKey: snap.docKey });
      return snap;
    }
    return {
      title: docMeta.title,
      text: previewText.trim(),
      docKey: docMeta.docKey,
    };
  };

  const handleAnalyze = async () => {
    jobAbortRef.current?.abort();
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setPipelineError(null);
    setLocateWarning(null);
    setRewrite(null);

    try {
      const snap = await readCurrentInput();
      if (!snap.text) {
        toast.error("The document has no readable text to analyze.");
        return;
      }

      setProcessing({ stage: "extract_clauses", progress: 2, stageMessage: "Uploading document text…" });
      const created = await contractActions.createFromContent(snap.text, snap.title);
      await setDocumentContractId(created._id, snap.docKey);
      setContract(created);

      const { job_id: extractJobId } = await contractActions.startExtraction(created._id);
      await followJob(extractJobId, "extract_clauses", controller.signal);

      const { job_id: complianceJobId } = await contractActions.startComplianceCheck(
        created._id,
        selectedPolicyIds.length > 0 ? selectedPolicyIds : null
      );
      await followJob(complianceJobId, "compliance_check", controller.signal);

      const finished = await contractActions.getContract(created._id);
      setContract(finished);
      setAppliedTexts({});
      setProcessing(null);
    } catch (err) {
      if (controller.signal.aborted) return;
      setProcessing(null);
      setPipelineError(extractErrorMessage(err));
    }
  };

  const handleReanalyze = async () => {
    if (!contract) return;
    jobAbortRef.current?.abort();
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setPipelineError(null);
    setLocateWarning(null);
    setRewrite(null);

    try {
      const snap = await readCurrentInput();
      if (!snap.text) {
        toast.error("The document has no readable text to analyze.");
        return;
      }

      const contentChanged = snap.text !== (contract.content ?? "").trim();

      if (contentChanged) {
        setProcessing({ stage: "extract_clauses", progress: 5, stageMessage: "Saving new version…" });
        const updated = await contractActions.updateContract(contract._id, {
          content: snap.text,
          name: snap.title,
          expected_version: contract.version,
        });
        setContract(updated);

        if (updated.active_job) {
          await followJob(updated.active_job.job_id, updated.active_job.job_type ?? "extract_clauses", controller.signal);
        }
      } else {
        if (contract.extraction.status !== "done") {
          const { job_id } = await contractActions.startExtraction(contract._id);
          await followJob(job_id, "extract_clauses", controller.signal);
        }
        const { job_id } = await contractActions.startComplianceCheck(
          contract._id,
          selectedPolicyIds.length > 0 ? selectedPolicyIds : contract.compliance.policy_ids ?? null
        );
        await followJob(job_id, "compliance_check", controller.signal);
      }

      const refreshed = await contractActions.getContract(contract._id);
      setContract(refreshed);
      setAppliedTexts({});
      setProcessing(null);
      toast.success("Contract re-analyzed");
    } catch (err) {
      if (controller.signal.aborted) return;
      setProcessing(null);
      const conflict = getVersionConflict(err);
      if (conflict) {
        const latest = await contractActions.getContract(contract._id).catch(() => null);
        if (latest) setContract(latest);
        toast.error(`Contract was updated in Derham Web to v${conflict.currentVersion}. Refreshed version — click Re-analyze again.`);
        return;
      }
      setPipelineError(extractErrorMessage(err));
    }
  };

  const handleRetry = async () => {
    if (!contract) {
      await handleAnalyze();
      return;
    }

    // A dropped stream doesn't stop the job: follow it again instead of starting one (that would be a 409).
    const latest = await contractActions.getContract(contract._id).catch(() => null);
    if (latest?.active_job) {
      setContract(latest);
      await resumeActiveJob(latest);
      return;
    }

    jobAbortRef.current?.abort();
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setPipelineError(null);

    try {
      const { job_id } = await contractActions.retryProcessing(contract._id);
      const isCompliance = contract.extraction.status === "done";
      await followJob(job_id, isCompliance ? "compliance_check" : "extract_clauses", controller.signal);

      let refreshed = await contractActions.getContract(contract._id);
      if (refreshed.extraction.status === "done" && refreshed.compliance.status !== "done") {
        const next = await contractActions.startComplianceCheck(
          contract._id,
          selectedPolicyIds.length > 0 ? selectedPolicyIds : null
        );
        await followJob(next.job_id, "compliance_check", controller.signal);
        refreshed = await contractActions.getContract(contract._id);
      }

      setContract(refreshed);
      setProcessing(null);
    } catch (err) {
      if (controller.signal.aborted) return;
      setProcessing(null);
      setPipelineError(extractErrorMessage(err));
    }
  };

  const handleUnlink = async () => {
    jobAbortRef.current?.abort();
    await setDocumentContractId(null, docMeta.docKey);
    setContract(null);
    setProcessing(null);
    setPipelineError(null);
    setRewrite(null);
    setAppliedTexts({});
    setLocateWarning(null);
  };

  const handleLocateClause = async (findingId: string, affected: AffectedClause, clauseObj?: Clause) => {
    setLocatingFindingId(findingId);
    setLocateWarning(null);
    try {
      const result = await searchAndSelectClause({
        excerpt: affected.excerpt,
        clauseText: clauseObj?.text || clauseObj?.content,
        heading: affected.heading || clauseObj?.heading,
      });
      if (!result.found) {
        setLocateWarning({
          findingId,
          message: result.reason || "Clause text not found in document.",
        });
      }
    } catch (err) {
      setLocateWarning({
        findingId,
        message: extractErrorMessage(err),
      });
    } finally {
      setLocatingFindingId(null);
    }
  };

  const handleRegenerate = async (clause: Clause, finding: ComplianceFinding) => {
    if (!contract || !clause.clause_id) return;
    setRegeneratingClauseId(clause.clause_id);
    setApplyError(null);
    try {
      const proposal = await contractActions.regenerateClause(contract._id, clause.clause_id);
      const applied = appliedTexts[clause.clause_id];
      setRewrite({
        clause: applied ? { ...clause, text: applied, content: undefined } : clause,
        finding,
        proposal,
        seq: ++rewriteSeqRef.current,
      });
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setRegeneratingClauseId(null);
    }
  };

  const handleApplyTrackChanges = async (newText: string) => {
    if (!rewrite) return;
    setApplyingRewrite(true);
    setApplyError(null);
    try {
      const cid = rewrite.clause.clause_id;
      const originalText = rewrite.clause.text || rewrite.clause.content || "";
      // Once applied, the finding's excerpt is old wording that now sits in Word as a tracked deletion.
      const excerpt =
        cid && cid in appliedTexts
          ? undefined
          : rewrite.finding.affected_clauses.find((a) => a.clause_id === cid)?.excerpt;
      const result = await replaceClauseInTrackChanges({
        originalText,
        excerpt,
        newText,
      });
      if (!result.ok) {
        setApplyError(result.reason || "Could not apply Track Changes in Word.");
        return;
      }

      if (cid) {
        setAppliedTexts((prev) => ({ ...prev, [cid]: newText }));
      }
      toast.success("Revision inserted in Track Changes");
      setRewrite(null);
    } catch (err) {
      setApplyError(extractErrorMessage(err));
    } finally {
      setApplyingRewrite(false);
    }
  };

  const handleDraftInChat = (finding: ComplianceFinding) => {
    const prompt = `Draft a compliant contract clause in the contract's language to resolve this missing clause finding under Algerian law:\n\n"${finding.title}" — ${finding.description}`;
    setPendingChatPrompt(prompt);
    setActiveTab("chat");
  };

  const handleLogout = async () => {
    jobAbortRef.current?.abort();
    await logout();
    setUser(null);
    setContract(null);
    setProcessing(null);
    setPipelineError(null);
    setRewrite(null);
    queryClient.clear();
  };

  if (authLoading) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <CircleNotchIcon className="size-6 animate-spin text-orange-600" />
      </div>
    );
  }

  if (!user) {
    return <LoginView onSuccess={setUser} />;
  }

  if (!user.org_id) {
    return <LoginView onSuccess={setUser} missingOrgUser={user} onSwitchAccount={handleLogout} />;
  }

  const isContractReady =
    contract && contract.extraction.status === "done" && contract.compliance.status !== "pending";

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <Header
        user={user}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        contractId={contract?._id ?? null}
        health={health}
        onLogout={() => void handleLogout()}
      />

      <main className="min-h-0 flex-1 overflow-y-auto">
      {activeTab === "chat" ? (
        <ChatView
          contractId={contract?._id ?? null}
          contractName={contract?.file_name ?? docMeta.title}
          isWordHost={isWordHost}
          pendingPrompt={pendingChatPrompt}
          onConsumePendingPrompt={() => setPendingChatPrompt(null)}
        />
      ) : loadingContract ? (
        <div className="flex items-center justify-center gap-2 p-8 text-xs text-muted-foreground">
          <CircleNotchIcon className="size-4 animate-spin text-orange-600" />
          Loading linked contract…
        </div>
      ) : processing ? (
        <ProcessingView
          documentTitle={contract?.file_name || docMeta.title}
          stage={processing.stage}
          progress={processing.progress}
          stageMessage={processing.stageMessage}
        />
      ) : pipelineError ? (
        <ErrorView
          message={pipelineError}
          disabled={aiDisabled}
          disabledReason={aiDisabledReason}
          onRetry={() => void handleRetry()}
          onReset={() => void handleUnlink()}
        />
      ) : rewrite && contract ? (
        <RewritePreview
          key={rewrite.seq}
          clause={rewrite.clause}
          finding={rewrite.finding}
          allFindings={contract.findings ?? contract.risks ?? []}
          proposal={rewrite.proposal}
          isWordHost={isWordHost}
          isApplying={applyingRewrite}
          isRegenerating={regeneratingClauseId === rewrite.clause.clause_id}
          applyError={applyError}
          onBack={() => {
            setRewrite(null);
            setApplyError(null);
          }}
          onRegenerateAgain={() => void handleRegenerate(rewrite.clause, rewrite.finding)}
          onApplyTrackChanges={(text) => void handleApplyTrackChanges(text)}
        />
      ) : isContractReady ? (
        <ResultsView
          contract={contract}
          isWordHost={isWordHost}
          appliedClauseIds={Object.keys(appliedTexts)}
          locatingFindingId={locatingFindingId}
          locateWarning={locateWarning}
          regeneratingClauseId={regeneratingClauseId}
          reanalyzing={!!processing}
          onLocateClause={(findingId, affected, clauseObj) => void handleLocateClause(findingId, affected, clauseObj)}
          onRegenerate={(clause, finding) => void handleRegenerate(clause, finding)}
          onDraftInChat={handleDraftInChat}
          onReanalyze={() => void handleReanalyze()}
          onUnlink={() => void handleUnlink()}
        />
      ) : (
        <ReadyView
          isWordHost={isWordHost}
          documentTitle={docMeta.title}
          previewText={previewText}
          onPreviewTextChange={setPreviewText}
          selectedPolicyIds={selectedPolicyIds}
          onSelectedPolicyIdsChange={setSelectedPolicyIds}
          isStarting={!!processing}
          onAnalyze={() => void handleAnalyze()}
        />
      )}
      </main>
    </div>
  );
}
