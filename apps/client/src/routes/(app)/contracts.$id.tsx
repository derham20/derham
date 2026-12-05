import { useHeader } from "@/stores/header";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { contractActions, ContractStatus, findingsForClause, type KeyField } from "@/actions/contracts";
import { extractErrorMessage, getVersionConflict, type VersionConflict } from "@/actions/api";
import { ConflictResolutionPanel } from "@/components/editor/conflict-resolution-panel";
import { useUpdateContract, contractKeys } from "@/actions/hooks/use-contracts";
import { jobsActions } from "@/actions/jobs";
import {
  SEGMENTATION_CHECKLIST,
  SEGMENTATION_TIPS,
  COMPLIANCE_CHECKLIST,
  COMPLIANCE_TIPS,
} from "@/lib/processing-steps";
import ContractProcessingStage from "@/components/upload/contract-processing-stage";
import { ArrowCounterClockwiseIcon, CircleNotchIcon, FileTextIcon, MagnifyingGlassPlusIcon, ShieldCheckIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState, useRef, useEffect, useMemo } from "react";
import { useTabs } from "@/components/ui/tabs";
import { Tabs as BuiTabs, TabList, Tab, TabPanel } from "@/components/base/tabs/tabs";
import { CollabTextEditor, type CollabEditorHandle } from "@/components/editor/collab-text-editor";
import type { CollabStatus } from "@/lib/collab-ws";
import { MetadataForm } from "@/components/editor/metadata-form";
import { ClauseSuggestions } from "@/components/editor/clause-suggestions";
import { TemplateDialog } from "@/components/editor/template-dialog";
import { Button } from "@/components/ui/button";
import type { ClauseSuggestion } from "@/lib/mocks";
import { getTemplateContent } from "@/lib/mocks";
import { debounce } from "@/lib/utils";
import { ContractSheet } from "@/components/contracts/contract-sheet";
import { OriginalFilePreview } from "@/components/contracts/original-file-preview";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { VerdictPanel } from "@/components/contracts/verdict-panel";
import { FindingsList } from "@/components/contracts/findings-list";
import { ContractActionBar } from "@/components/contracts/contract-action-bar";
import { CopilotAssistant } from "@/components/contracts/copilot-assistant";
import { CommentsPanel } from "@/components/contracts/comments-panel";
import { ReviewCard } from "@/components/contracts/review-card";
import { ReviewComparison } from "@/components/contracts/review-comparison";
import { ContractActivity } from "@/components/contracts/contract-activity";
import { KeyFacts } from "@/components/contracts/key-facts";
import type { Clause, Severity } from "@/actions/contracts";
import {
  suggestionsActions,
  type ClauseSuggestion as APIClauseSuggestion,
} from "@/actions/suggestions";
import { useAiActionsDisabled } from "@/actions/hooks/use-health";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { toast } from "sonner";
import { Skeleton } from "@/components/base/skeleton/skeleton";

export const Route = createFileRoute("/(app)/contracts/$id")({
  component: RouteComponent,
});

// Convert API suggestion format to UI format
const convertSuggestionToUI = (
  apiSuggestion: APIClauseSuggestion,
  index: number
): ClauseSuggestion => {
  return {
    id: `suggestion-${index}`,
    title: apiSuggestion.title,
    type: apiSuggestion.action || "add",
    content: apiSuggestion.body,
    tags: apiSuggestion.tags.map((tag) => tag.name),
  };
};

// Fetch AI-powered suggestions from the API
const fetchSuggestions = async (
  content: string,
  query?: string
): Promise<{ suggestions: ClauseSuggestion[]; paragraph?: string }> => {
  console.log(`Analyzing ${content.length} characters for suggestions...`);
  if (query) {
    console.log(`Query: ${query}`);
  }

  try {
    const result = await suggestionsActions.generateSuggestions(content, query);

    // Convert API format to UI format
    const suggestions = result.suggestions.map((suggestion, index) =>
      convertSuggestionToUI(suggestion, index)
    );

    return {
      suggestions,
      paragraph: result.paragraph,
    };
  } catch (error) {
    console.error("Failed to fetch AI suggestions:", error);
    // Fallback to empty array on error
    return { suggestions: [] };
  }
};

interface DraftMetadata {
  title: string;
  category: string;
}

function RouteComponent() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();

  const {
    data: contract,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: contractKeys.detail(id),
    queryFn: () => contractActions.getContract(id),
  });

  const { disabled: aiDisabled, reason: aiDisabledReason } = useAiActionsDisabled();

  // The (app) layout's beforeLoad already ensures this is cached before any
  // child route renders, so this is synchronous in practice — no loading
  // branch needed before handing an identity to the collab room's awareness.
  const { data: currentUser } = useQuery(currentUserQueryOptions);
  const collaborator = useMemo(
    () => (currentUser ? { id: currentUser.id, name: currentUser.full_name } : { id: "me", name: "You" }),
    [currentUser]
  );

  // Live progress for the contract's in-flight pipeline job (if any) — the
  // contract query's own active_job.progress is just a snapshot from when
  // the page loaded, so it's re-streamed here for real-time updates.
  const [liveProgress, setLiveProgress] = useState(0);
  const watchedJobId = useRef<string | null>(null);

  useEffect(() => {
    const job = contract?.active_job;
    if (!job || watchedJobId.current === job.job_id) return;

    watchedJobId.current = job.job_id;
    setLiveProgress(job.progress);

    (async () => {
      try {
        await jobsActions.resumeJob(job.job_id, (update) =>
          setLiveProgress(update.progress)
        );
      } catch {
        // Job failed — surfaced via the refetched contract's own status
        // (rejected) rather than a separate error path here.
      } finally {
        watchedJobId.current = null;
        queryClient.invalidateQueries({ queryKey: contractKeys.detail(id) });
      }
    })();
  }, [contract?.active_job, id, queryClient]);

  const [metadata, setMetadata] = useState<DraftMetadata>({
    title: "",
    category: "",
  });
  const [content, setContent] = useState("");
  const [isTemplateDialogOpen, setIsTemplateDialogOpen] = useState(false);
  // Edit mode's side panel: the original file (default) or AI suggestions.
  const [showSuggestions, setShowSuggestions] = useState(false);
  const editorRef = useRef<CollabEditorHandle | null>(null);
  // While live, the shared room saves the text itself (in batches, FR-COL-02); Save then only sends the details.
  const [collabStatus, setCollabStatus] = useState<CollabStatus>("connecting");

  // Copilot Assistant State
  const [isCopilotOpen, setIsCopilotOpen] = useState(false);
  const [selectedClause, setSelectedClause] = useState<Clause | null>(null);
  const [versionConflict, setVersionConflict] = useState<VersionConflict | null>(null);
  const [insertedSuggestionIds, setInsertedSuggestionIds] = useState<Set<string>>(new Set());
  // Findings rail: severity filter (from the verdict) and clause scope (from a clause's marker).
  const [severityFilter, setSeverityFilter] = useState<Severity | null>(null);
  const [findingsClauseId, setFindingsClauseId] = useState<string | null>(null);
  // Set when a risk finding's "Affected Clauses" is clicked from the
  // Overview tab (FR-UI-03) — jumps to and rings the target clause.
  const [highlightClauseId, setHighlightClauseId] = useState<string | null>(null);
  // Set when an Activity entry's "v{N}" link is clicked (#47 follow-up) —
  // jumps to and rings that version's row in the Versions tab.
  const [highlightVersion, setHighlightVersion] = useState<number | null>(null);

  // The rail's tab and the page mode live in the URL, so both are linkable.
  // The document's key facts: a tab of their own, first, and opened by default once there are some.
  const keyFacts = contract?.profile?.key_fields ?? [];
  const { activeTab: tabParam, setActiveTab } = useTabs({
    tabs: [
      { id: "facts", label: "Key facts" },
      { id: "findings", label: "Findings" },
      { id: "comments", label: "Comments" },
      { id: "history", label: "History" },
    ],
    defaultTab: keyFacts.length ? "facts" : "findings",
  });
  const { activeTab: mode, setActiveTab: setMode } = useTabs({
    tabs: [
      { id: "view", label: "View" },
      { id: "edit", label: "Edit" },
    ],
    searchParam: "mode",
    defaultTab: "view",
  });
  const isEditing = mode === "edit";
  // FR-WF-02: a reviewer comparing the original with the version under review. Ends with the review (a decision
  // moves the contract out of review).
  const [reviewingState, setReviewing] = useState(false);
  const reviewing = reviewingState && contract?.status === ContractStatus.UNDER_REVIEW;
  // Older links (?tab=overview, ?tab=clauses…) land on Findings.
  const activeTab = ["facts", "findings", "comments", "history"].includes(tabParam) ? tabParam : "findings";

  /** Scrolls to a key fact's words in the document and makes them pulse; else opens the clause it's in. */
  const showFact = (field: KeyField) => {
    const mark = document.querySelector<HTMLElement>(`[data-key-fact="${CSS.escape(field.key)}"]`);
    if (mark) {
      mark.scrollIntoView({ behavior: "smooth", block: "center" });
      mark.classList.remove("key-fact-flash");
      void mark.offsetWidth; // restart the pulse
      mark.classList.add("key-fact-flash");
      return;
    }
    if (field.clause_id) handleNavigateToClause(field.clause_id);
  };

  // Mutation for fetching suggestions
  const suggestionsMutation = useMutation({
    mutationFn: ({ content, query }: { content: string; query?: string }) =>
      fetchSuggestions(content, query),
    onError: (error) => {
      console.error("Failed to fetch suggestions:", error);
      toast.error("Failed to fetch AI suggestions");
    },
  });

  // Mutation for updating contract
  const updateContractMutation = useUpdateContract();

  // Retries whichever stage crashed for a PROCESSING_FAILED contract, then
  // refetches so the newly-enqueued job's active_job is picked up and the
  // live processing screen takes over.
  const retryMutation = useMutation({
    mutationFn: () => contractActions.retryProcessing(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: contractKeys.detail(id) });
    },
    onError: (error) => {
      console.error("Failed to retry processing:", error);
      toast.error("Failed to restart processing");
    },
  });

  // Create a debounced function to fetch suggestions
  const debouncedFetchSuggestions = useMemo(
    () =>
      debounce((content: string, mutate: typeof suggestionsMutation.mutate) => {
        // Same 8000-char cap as the write flow (contracts.create.write.tsx)
        // — this used to cap at 1200, so AI suggestions silently stopped
        // firing on any contract past a short first paragraph.
        if (content.trim() && content.length < 8000) {
          mutate({ content });
        }
      }, 15000),
    [] // Empty dependency array - function is created only once
  );

  // Initialize metadata and content from contract data
  useEffect(() => {
    if (contract) {
      setMetadata({
        title: contract.file_name || "",
        category: contract.category || "",
      });
      setContent(contract.content || "");
    }
  }, [contract]);

  // Trigger debounced suggestions when content changes — skipped while the
  // LLM is known to be unreachable (PRD FR-AI-05), instead of firing a
  // request that will just fail.
  useEffect(() => {
    if (aiDisabled) return;
    debouncedFetchSuggestions(content, suggestionsMutation.mutate);
  }, [content, debouncedFetchSuggestions, suggestionsMutation.mutate, aiDisabled]);

  const handleInsertClause = (clause: ClauseSuggestion) => {
    if (insertedSuggestionIds.has(clause.id)) return;

    const editor = editorRef.current;
    const hasSelection = editor?.hasSelection() ?? false;

    // Remove has no body to insert — it only makes sense against a
    // selected clause, so without one there's nothing to act on.
    if (clause.type === "remove") {
      if (!hasSelection) {
        toast.error("Select the clause you want to remove first");
        return;
      }
      editor?.removeSelection();
      setInsertedSuggestionIds((prev) => new Set(prev).add(clause.id));
      return;
    }

    // Modify/clarify/strengthen replace whatever's selected. With nothing
    // selected (and for "add") it falls back to inserting as new text —
    // matching the hint shown under each suggestion in the AI panel.
    if (hasSelection && clause.type !== "add") {
      editor?.replaceSelection(clause.content);
      setInsertedSuggestionIds((prev) => new Set(prev).add(clause.id));
      return;
    }

    editor?.appendText(clause.content);
    setInsertedSuggestionIds((prev) => new Set(prev).add(clause.id));
  };

  // Finding → clause deep link (FR-UI-03): scroll the document to the clause
  // and ring it for a moment.
  const handleNavigateToClause = (clauseId: string) => {
    setHighlightClauseId(clauseId);
  };

  const handleShowClauseFindings = (clauseId: string) => {
    setFindingsClauseId(clauseId);
    setSeverityFilter(null);
    setActiveTab("findings");
  };

  const handleSeverity = (severity: Severity) => {
    setSeverityFilter(severity);
    setFindingsClauseId(null);
    setActiveTab("findings");
  };

  useEffect(() => {
    if (isEditing || !highlightClauseId) return;
    const el = document.getElementById(`clause-${highlightClauseId}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setHighlightClauseId(null), 2500);
    return () => clearTimeout(timer);
  }, [isEditing, highlightClauseId]);

  // A past version open in the document (read-only); null: the latest.
  const [viewedVersion, setViewedVersion] = useState<number | null>(null);
  const handleViewVersion = (version: number) => {
    setViewedVersion(version === contract?.version ? null : version);
    setHighlightVersion(version);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (activeTab !== "history" || highlightVersion === null) return;
    const el = document.getElementById(`version-${highlightVersion}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setHighlightVersion(null), 2500);
    return () => clearTimeout(timer);
  }, [activeTab, highlightVersion]);

  const handleAskAI = (query: string) => {
    suggestionsMutation.mutate({ content, query });
  };

  const saveContent = async (expectedVersion?: number) => {
    if (!id) return;

    try {
      await updateContractMutation.mutateAsync({
        id,
        data: {
          // The formatted document, so a save keeps the fonts, colours and layout.
          ...(editorRef.current?.getDoc() ? { content_doc: editorRef.current.getDoc() } : { content }),
          name: metadata.title,
          category: metadata.category,
          expected_version: expectedVersion,
        },
      });

      toast.success("Contract saved");
      setVersionConflict(null);
      setMode("view");
    } catch (error) {
      // #81: a save can hit a fresh conflict even on retry (someone saved
      // again in the meantime) — re-show the panel with the newer state
      // rather than assuming one retry always resolves it.
      const conflict = getVersionConflict(error);
      if (conflict) {
        // FR-COL-07 (#85): while live in the collaborative room, everyone's
        // edits already merged through the CRDT before either side ever
        // saves — a stale `expected_version` here just means someone
        // else's checkpoint landed first, not a real divergence. If the
        // content the server just told us is current is identical to what
        // we're about to save, retry once against that version instead of
        // showing the reload-vs-keep-mine panel. A genuine offline/
        // reconnect divergence (content actually differs) still falls
        // through to the panel below.
        if (conflict.currentContent === content) {
          return saveContent(conflict.currentVersion);
        }
        setVersionConflict(conflict);
        return;
      }
      console.error("Failed to save changes:", error);
      // Error toast is already handled by the mutation's onError
    }
  };

  // While live the room holds the text: save it now (not on the next pause), then show the saved contract
  // everywhere it appears (the sheet, its history, the home feed).
  const [savingLive, setSavingLive] = useState(false);
  const saveLiveEdits = async () => {
    await editorRef.current?.flushPending();
    await contractActions.saveLiveEdits(id);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: contractKeys.detail(id) }),
      queryClient.invalidateQueries({ queryKey: ["activity", "changes"] }),
    ]);
  };
  const closeLiveEditor = async () => {
    setSavingLive(true);
    try {
      await saveLiveEdits();
      setMode("view");
    } catch (error) {
      toast.error(extractErrorMessage(error));
    } finally {
      setSavingLive(false);
    }
  };

  const handleSaveChanges = async () => {
    if (!content.trim()) return;
    if (collabStatus !== "live") return saveContent(contract?.version);
    setSavingLive(true);
    try {
      await saveLiveEdits();
    } catch (error) {
      toast.error(extractErrorMessage(error));
      setSavingLive(false);
      return;
    }
    setSavingLive(false);
    // Sending the text too would credit everyone's unsaved live edits to whoever pressed Save.
    const name = metadata.title !== (contract?.file_name || "") ? metadata.title : undefined;
    const category = metadata.category !== (contract?.category || "") ? metadata.category : undefined;
    if (name !== undefined || category !== undefined) {
      // The room raises the version with each saved change, so ours may be behind. Only the details are sent,
      // so saving them on top of the latest version loses nothing: retry once with the version the 409 gives.
      const save = (expected_version: number) =>
        contractActions.updateContract(id, { name, category, expected_version });
      try {
        try {
          await save(contract?.version ?? 1);
        } catch (error) {
          const conflict = getVersionConflict(error);
          if (!conflict) throw error;
          await save(conflict.currentVersion);
        }
        queryClient.invalidateQueries({ queryKey: contractKeys.detail(id) });
      } catch (error) {
        toast.error(extractErrorMessage(error));
        return;
      }
    }
    toast.success("Saved");
    setMode("view");
  };

  // #81: overwrite the other person's save with this tab's draft, now that
  // the conflict panel has surfaced what it would be overwriting — saves
  // against the version the server told us is current in the 409.
  const handleKeepMine = () => {
    if (!versionConflict) return;
    return saveContent(versionConflict.currentVersion);
  };

  // #81: discard this tab's unsaved draft and load the server's current
  // content instead. The contract-refresh effect (see the useEffect
  // syncing metadata/content from `contract`) re-syncs local state once
  // this refetch lands.
  const handleKeepTheirs = () => {
    setVersionConflict(null);
    queryClient.invalidateQueries({ queryKey: contractKeys.detail(id) });
  };

  const handleRegenerateClause = (clause: Clause) => {
    setSelectedClause(clause);
    setIsCopilotOpen(true);
  };

  useHeader(contract?.file_name || "Contract");

  if (isLoading) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading contract" className="space-y-4">
        <div className="flex gap-2 border-b pb-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} shape="text" className="h-5 w-24" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center max-w-md">
          <WarningCircleIcon className="size-12 mx-auto mb-4 text-destructive" />
          <h2 className="text-xl font-semibold mb-2">Couldn't load this contract</h2>
          <p className="text-muted-foreground mb-4">
            {error instanceof Error ? error.message : "Unknown error occurred"}
          </p>
          <Button variant="outline" onClick={() => refetch()}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!contract) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <FileTextIcon className="size-12 mx-auto mb-4 text-muted-foreground" />
          <p className="text-muted-foreground">Contract not found</p>
        </div>
      </div>
    );
  }

  // Clause extraction or the compliance check is still running for this
  // contract — show the same live processing screen used during the write
  // flow instead of details (clauses/risks) that don't fully exist yet.
  if (contract.active_job) {
    const isCompliance = contract.active_job.job_type === "compliance_check";
    return (
      <ContractProcessingStage
        icon={isCompliance ? ShieldCheckIcon : MagnifyingGlassPlusIcon}
        title={isCompliance ? "Checking compliance" : "Reading the contract and its clauses"}
        progress={liveProgress}
        checklist={isCompliance ? COMPLIANCE_CHECKLIST : SEGMENTATION_CHECKLIST}
        tips={isCompliance ? COMPLIANCE_TIPS : SEGMENTATION_TIPS}
      />
    );
  }

  // The pipeline stopped on its own (bad OCR, empty content, agent error) —
  // not a rejection. Offer a retry instead of showing a dead-end verdict.
  if (contract.status === ContractStatus.PROCESSING_FAILED) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center max-w-md">
          <WarningCircleIcon className="size-12 mx-auto mb-4 text-orange-700" />
          <h2 className="text-xl font-semibold mb-2">Processing stopped</h2>
          <p className="text-muted-foreground mb-6">
            Something went wrong while reading or checking this contract, so
            processing stopped automatically — nobody rejected it. You can
            restart it.
          </p>
          <Button
            onClick={() => retryMutation.mutate()}
            disabled={retryMutation.isPending}
          >
            {retryMutation.isPending ? (
              <>
                <CircleNotchIcon className="size-4 animate-spin" />
                Restarting…
              </>
            ) : (
              <>
                <ArrowCounterClockwiseIcon className="size-4" />
                Restart processing
              </>
            )}
          </Button>
        </div>
      </div>
    );
  }

  const findings = contract.findings ?? contract.risks ?? [];
  const findingsClause = contract.clauses?.find((c) => c.clause_id === findingsClauseId);

  if (isEditing) {
    return (
      <div className="space-y-4">
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
          <div className="min-w-0 space-y-4">
            {versionConflict && (
              <ConflictResolutionPanel
                conflict={versionConflict}
                myContent={content}
                onKeepMine={handleKeepMine}
                onKeepTheirs={handleKeepTheirs}
                isSaving={updateContractMutation.isPending}
              />
            )}

            <MetadataForm
              metadata={metadata}
              onMetadataChange={setMetadata}
              showSuggestions={showSuggestions}
              onShowSuggestionsChange={setShowSuggestions}
              onTemplatesClick={() => setIsTemplateDialogOpen(true)}
            />

            {/* The text read from the file (OCR) or written here: correct it against the original. */}
            <CollabTextEditor
              ref={editorRef}
              contractId={id}
              initialDoc={contract.content_doc ?? { type: "doc", content: [] }}
              collaborator={collaborator}
              onContentChange={setContent}
              onStatusChange={setCollabStatus}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-28">
            <SegmentedControl
              aria-label="Side panel"
              selectedKeys={[showSuggestions ? "suggestions" : "original"]}
              onSelectionChange={(keys) => {
                const next = [...keys][0];
                if (next) setShowSuggestions(next === "suggestions");
              }}
            >
              <SegmentedControlItem id="original">Original file</SegmentedControlItem>
              <SegmentedControlItem id="suggestions">AI suggestions</SegmentedControlItem>
            </SegmentedControl>
            {showSuggestions ? (
              <div className="max-h-[calc(100dvh-12rem)] min-w-0">
                <ClauseSuggestions
                  suggestions={suggestionsMutation.data?.suggestions || []}
                  onInsertClause={handleInsertClause}
                  onAskAI={handleAskAI}
                  isLoading={suggestionsMutation.isPending}
                  paragraph={suggestionsMutation.data?.paragraph}
                  disabledReason={aiDisabledReason}
                  insertedIds={insertedSuggestionIds}
                />
              </div>
            ) : (
              <OriginalFilePreview contractId={id} contract={contract} className="max-h-[calc(100dvh-14rem)]" />
            )}
          </div>
        </div>

        {/* Sticky save bar: always reachable, however long the contract. */}
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card/95 p-3 shadow-island backdrop-blur">
          <p className="text-sm text-muted-foreground">
            {collabStatus === "live"
              ? "Live: everyone's edits are saved as you pause. Save to save them now."
              : `Editing version ${contract.version}. Saving creates version ${contract.version + 1}.`}
          </p>
          <div className="flex items-center gap-2">
            {collabStatus === "live" ? (
              // Live edits are already shared with everyone: closing saves them, it can't discard them.
              <Button variant="outline" onClick={closeLiveEditor} disabled={savingLive}>
                Close
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setMode("view")} disabled={updateContractMutation.isPending}>
                Cancel
              </Button>
            )}
            <Button
              onClick={handleSaveChanges}
              disabled={updateContractMutation.isPending || savingLive || !content.trim() || !!versionConflict}
            >
              {updateContractMutation.isPending || savingLive ? (
                <>
                  <CircleNotchIcon aria-hidden className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save changes"
              )}
            </Button>
          </div>
        </div>

        <TemplateDialog
          isOpen={isTemplateDialogOpen}
          onOpenChange={setIsTemplateDialogOpen}
          onSelectTemplate={(templateId) => {
            editorRef.current?.setContent(getTemplateContent(templateId));
            editorRef.current?.focus();
            setIsTemplateDialogOpen(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ContractActionBar
        contractId={id}
        contract={contract}
        onEdit={() => setMode("edit")}
        reviewing={reviewing}
        onStartReview={() => setReviewing(true)}
        onEndReview={() => setReviewing(false)}
      />

      {/* FR-WF-02: reviewing, the original and this version side by side, the whole width; then the decision. */}
      {reviewing && <ReviewComparison contract={contract} onClose={() => setReviewing(false)} />}

      {/* The real contract on the left, what to do about it on the right. Stacks below lg. */}
      <div className={reviewing ? "hidden" : "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]"}>
        <ContractSheet
          contract={contract}
          viewedVersion={viewedVersion}
          onViewVersion={(v) => setViewedVersion(v === contract.version ? null : v)}
          highlightedClauseId={highlightClauseId}
          onShowClauseFindings={handleShowClauseFindings}
          onFixClause={handleRegenerateClause}
        />

        <aside aria-label="Findings, comments and history" className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-28">
          {/* The verdict, compact, beside the document: the document keeps the page's height. */}
          <VerdictPanel contract={contract} onSeverity={handleSeverity} compact />
          <ReviewCard contract={contract} onShowClause={handleNavigateToClause} />
          <BuiTabs selectedKey={activeTab} onSelectionChange={(key) => setActiveTab(String(key))}>
            <TabList aria-label="Contract panels">
              <Tab id="facts" count={keyFacts.length || undefined}>
                Key facts
              </Tab>
              <Tab id="findings" count={findings.length || undefined}>
                Findings
              </Tab>
              <Tab id="comments">Comments</Tab>
              <Tab id="history">History</Tab>
            </TabList>
            <div className="mt-3 lg:max-h-[calc(100dvh-13rem)] lg:overflow-y-auto lg:pe-1">
              <TabPanel id="facts">
                {keyFacts.length ? (
                  <KeyFacts fields={keyFacts} onShowFact={showFact} />
                ) : (
                  <p className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground shadow-island">
                    No key facts yet: they appear once the document has been analysed.
                  </p>
                )}
              </TabPanel>
              <TabPanel id="findings">
                <FindingsList
                  findings={findings}
                  checked={contract.compliance_score != null}
                  severity={severityFilter}
                  onSeverityChange={setSeverityFilter}
                  clauseId={findingsClauseId}
                  clauseLabel={findingsClause?.heading}
                  onClearClause={() => setFindingsClauseId(null)}
                  onNavigateToClause={handleNavigateToClause}
                />
              </TabPanel>
              <TabPanel id="comments" className="flex flex-col gap-3">
                <CommentsPanel contractId={id} />
              </TabPanel>
              <TabPanel id="history" className="flex flex-col gap-3">
                <ContractActivity contractId={id} viewedVersion={viewedVersion} onViewVersion={handleViewVersion} />
              </TabPanel>
            </div>
          </BuiTabs>
        </aside>
      </div>

      {/* Copilot Assistant */}
      {selectedClause && (
        <CopilotAssistant
          isOpen={isCopilotOpen}
          onClose={() => {
            setIsCopilotOpen(false);
            setSelectedClause(null);
          }}
          contractId={id}
          contractVersion={contract.version}
          clause={selectedClause}
          findings={findingsForClause(contract.risks, selectedClause.clause_id)}
          hasBeenAnalyzed={!!contract.risks}
        />
      )}
    </div>
  );
}
