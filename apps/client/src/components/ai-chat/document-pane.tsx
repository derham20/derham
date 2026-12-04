import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { EditorContent, useEditor } from "@tiptap/react";
import { motion, useReducedMotion } from "motion/react";
import Collaboration from "@tiptap/extension-collaboration";
import {
  ArrowSquareOutIcon,
  ChatCircleDotsIcon,
  NotePencilIcon,
  ShieldWarningIcon,
  SparkleIcon,
  TranslateIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useContract } from "@/actions/hooks/use-contracts";
import { Chip } from "@/components/base/badges/chip";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { ChatMarks, chatMarksKey, type ChatMark } from "@/components/editor/chat-marks";
import { RichDocumentView } from "@/components/editor/rich-document-view";
import { richExtensions, type RichDoc } from "@/components/editor/rich-extensions";
import { getStatusLabel, STATUS_CHIP } from "@/lib/contract-status";
import { createCollabConnection, type CollabConnection, type CollabStatus } from "@/lib/collab-ws";
import { cn } from "@/lib/utils";
import { useCopilot } from "@/stores/copilot";

const LOCKED = new Set(["approved", "signed"]);
const ARABIC = /[؀-ۿ]/;

/**
 * FR-AI-13: the contract beside the chat, live. It is the shared document people co-edit, opened read-only, so an
 * edit the assistant types after you accept it appears here as it is typed (and for anyone else who has it open).
 * Proposals, the passage you selected and what was just written are marked in it. Select text to act on it.
 */
export function DocumentPane({ contractId, onClose }: { contractId: string; onClose?: () => void }) {
  const { data: contract, isLoading, isError } = useContract(contractId);
  const [connection, setConnection] = useState<CollabConnection | null>(null);
  const [status, setStatus] = useState<CollabStatus>("connecting");
  // The document shows once it has synced (not empty, then filling in); a reconnect later doesn't hide it again.
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    if (status === "live") setSynced(true);
  }, [status]);
  const reduceMotion = useReducedMotion();

  // One live connection per contract, for as long as the pane shows it.
  useEffect(() => {
    const conn = createCollabConnection(contractId);
    const off = conn.onStatus(setStatus);
    conn.connect();
    setConnection(conn);
    return () => {
      off();
      conn.disconnect();
      setConnection(null);
    };
  }, [contractId]);

  const typing = useCopilot((s) => s.typingId);
  const locked = !!contract && LOCKED.has(contract.status);

  return (
    <section aria-label="Contract preview" className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-island">
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col">
          {contract ? (
            <span dir="auto" className="truncate text-sm font-semibold">{contract.file_name}</span>
          ) : (
            <Skeleton className="h-4 w-40" />
          )}
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", status === "live" ? "bg-green-600" : "bg-muted-foreground/50")} />
            {typing ? (
              <span className="flex items-center gap-1 font-medium text-orange-700">
                <SparkleIcon weight="fill" className="size-3 animate-pulse" />
                Derham AI is typing…
              </span>
            ) : status === "live" ? (
              "Live: changes appear as they're made"
            ) : status === "denied" ? (
              "View only"
            ) : (
              "Connecting…"
            )}
          </span>
        </div>
        {contract && <Chip color={STATUS_CHIP[contract.status] ?? "gray"}>{getStatusLabel(contract.status)}</Chip>}
        {typeof contract?.compliance_score === "number" && (
          <Chip color="soft" className="tabular-nums">{Math.round(contract.compliance_score)}/100</Chip>
        )}
        <Link
          to="/contracts/$id"
          params={{ id: contractId }}
          className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Open the contract page"
        >
          <ArrowSquareOutIcon className="size-4" />
          <span className="sr-only">Open the contract page</span>
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-4" />
            <span className="sr-only">Close the preview</span>
          </button>
        )}
      </header>

      {locked && (
        <p className="border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
          This contract is {getStatusLabel(contract!.status).toLowerCase()}: its text can't change, so edits can't be
          proposed or applied.
        </p>
      )}

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {(isLoading || (contract && status !== "denied" && !synced)) && (
          <div className="flex flex-col gap-3 p-6" role="status" aria-label="Loading the contract">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-5/6" />
          </div>
        )}
        {isError && <p className="p-6 text-sm text-muted-foreground">This contract couldn't be opened.</p>}
        {contract && (status === "denied" || (connection && synced)) && (
          // The document pulls up into the pane, just after the pane itself slides in.
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          >
            {status === "denied" ? (
              <RichDocumentView doc={contract.content_doc as RichDoc} contractId={contractId} />
            ) : (
              <LiveDocument connection={connection!} contractId={contractId} locked={locked} />
            )}
          </motion.div>
        )}
      </div>
    </section>
  );
}

function LiveDocument({ connection, contractId, locked }: { connection: CollabConnection; contractId: string; locked: boolean }) {
  const proposals = useCopilot((s) => s.proposals);
  const focusId = useCopilot((s) => s.focusId);
  const applied = useCopilot((s) => s.applied);
  const selection = useCopilot((s) => s.selection);
  const containerRef = useRef<HTMLDivElement>(null);

  const editor = useEditor(
    {
      editable: false,
      textDirection: "auto", // Arabic paragraphs right to left, French and English left to right
      extensions: [
        ...richExtensions({ collaborative: true, contractId }),
        Collaboration.configure({ document: connection.doc, field: "document" }),
        ChatMarks,
      ],
      editorProps: { attributes: { class: "rich-doc px-8 py-6 outline-none", "aria-label": "Contract text" } },
    },
    [connection],
  );

  // The marks follow the chat: pending proposals (with a ghost of their new words), the one in focus, what was just
  // written, and the selection being worked on.
  const marks = useMemo<ChatMark[]>(() => {
    const out: ChatMark[] = proposals
      .filter((p) => p.status === "pending" && p.contract_id === contractId)
      .map((p) => ({
        id: p.id,
        text: p.target,
        kind: p.id === focusId ? "focus" : "proposed",
        ghost: p.kind === "delete" ? undefined : p.new_text,
        insert: p.kind === "insert",
      }));
    for (const a of applied) out.push({ id: a.id, text: a.text, kind: "applied" });
    if (selection) out.push({ text: selection, kind: "referenced" });
    return out;
  }, [proposals, focusId, applied, selection, contractId]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(chatMarksKey, marks));
  }, [editor, marks]);

  // The proposal under the pointer, or the words just written, come into view.
  useEffect(() => {
    const id = focusId ?? applied.at(-1)?.id;
    if (!id) return;
    const el = containerRef.current?.querySelector(`[data-chat-mark="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusId, applied]);

  return (
    <div ref={containerRef} className="relative">
      <EditorContent editor={editor} />
      {!locked && <SelectionActions containerRef={containerRef} />}
    </div>
  );
}

/** Select a passage, then act on it: the passage stays marked while the assistant answers or proposes an edit. */
function SelectionActions({ containerRef }: { containerRef: React.RefObject<HTMLDivElement | null> }) {
  const [picked, setPicked] = useState<{ text: string; top: number; left: number } | null>(null);
  const setSelection = useCopilot((s) => s.setSelection);
  const ask = useCopilot((s) => s.ask);

  useEffect(() => {
    const onUp = () => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? "";
      const root = containerRef.current;
      if (!sel || !root || !text || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
        setPicked(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      const box = root.getBoundingClientRect();
      setPicked({ text: text.slice(0, 2000), top: rect.top - box.top - 44, left: Math.max(8, rect.left - box.left) });
    };
    document.addEventListener("mouseup", onUp);
    return () => document.removeEventListener("mouseup", onUp);
  }, [containerRef]);

  if (!picked) return null;
  const quote = `«${picked.text}»`;
  const toArabic = !ARABIC.test(picked.text);
  const act = (prompt: string, send = true) => {
    setSelection(picked.text);
    ask(prompt, send);
    setPicked(null);
    window.getSelection()?.removeAllRanges();
  };
  const actions = [
    { label: "Ask about this", icon: ChatCircleDotsIcon, run: () => act(`About this passage of the contract: ${quote}\n`, false) },
    { label: "Rewrite", icon: NotePencilIcon,
      run: () => act(`Rewrite this passage so it reads clearly and stays valid under Algerian law. Call propose_edit with exactly this passage as the target: ${quote}`) },
    { label: "Make it stricter", icon: ShieldWarningIcon,
      run: () => act(`Make this passage stricter and better protect our side, within what Algerian law allows. Call propose_edit with exactly this passage as the target: ${quote}`) },
    { label: toArabic ? "Translate to Arabic" : "Translate to French", icon: TranslateIcon,
      run: () => act(`Translate this passage into ${toArabic ? "Arabic" : "French"}, keeping its legal meaning. Call propose_edit with exactly this passage as the target: ${quote}`) },
  ];

  return (
    <div
      role="toolbar"
      aria-label="Act on the selected text"
      className="absolute z-10 flex items-center gap-0.5 rounded-full border bg-popover p-1 shadow-island"
      style={{ top: Math.max(0, picked.top), left: picked.left }}
      onMouseDown={(e) => e.preventDefault() /* keep the selection while clicking */}
    >
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          onClick={a.run}
          className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none"
        >
          <a.icon className="size-3.5" />
          {a.label}
        </button>
      ))}
    </div>
  );
}
