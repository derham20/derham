import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { EditorState, EditorSelection } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { yCollab } from "y-codemirror.next";
import {
  CircleNotchIcon,
  CodeIcon,
  LinkSimpleIcon,
  ListBulletsIcon,
  ParagraphIcon,
  QuotesIcon,
  TextBIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/base/select/select";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { cn } from "@/lib/utils";
import { MarkdownPreview } from "@/components/editor/markdown-preview";
import {
  createCollabConnection,
  cursorColorFor,
  type CollabStatus,
  type CollabUser,
} from "@/lib/collab-ws";

// FR-COL-08/09 (#85): CodeMirror 6 bound to the contract's shared Y.Text
// over the collab room WebSocket, replacing the plain <Textarea>. All the
// toolbar commands below operate on CodeMirror's EditorView/selection API
// (view.dispatch(state.changeByRange(...))) instead of the old raw
// textareaRef.current.selectionStart/End splicing — that API doesn't exist
// on a CodeMirror view, and even if it did, mutating .value directly would
// bypass Yjs entirely and never reach other collaborators.

function wrapSelection(view: EditorView, before: string, after: string, placeholder: string) {
  view.dispatch(
    view.state.changeByRange((range) => {
      const selected = range.empty ? placeholder : view.state.sliceDoc(range.from, range.to);
      const insert = before + selected + after;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(range.from + before.length, range.from + before.length + selected.length),
      };
    })
  );
  view.focus();
}

function prefixLines(view: EditorView, prefix: string) {
  view.dispatch(
    view.state.changeByRange((range) => {
      const startLine = view.state.doc.lineAt(range.from);
      const endLine = view.state.doc.lineAt(range.to);
      const block = view.state.sliceDoc(startLine.from, endLine.to);
      const prefixed = block
        .split("\n")
        .map((line) => (line.startsWith(prefix) ? line : prefix + line))
        .join("\n");
      return {
        changes: { from: startLine.from, to: endLine.to, insert: prefixed },
        range: EditorSelection.range(startLine.from, startLine.from + prefixed.length),
      };
    })
  );
  view.focus();
}

function clearLinePrefix(view: EditorView) {
  view.dispatch(
    view.state.changeByRange((range) => {
      const startLine = view.state.doc.lineAt(range.from);
      const endLine = view.state.doc.lineAt(range.to);
      const block = view.state.sliceDoc(startLine.from, endLine.to);
      const cleared = block
        .split("\n")
        .map((line) => line.replace(/^(#{1,6}\s+|>\s+|-\s+)/, ""))
        .join("\n");
      return {
        changes: { from: startLine.from, to: endLine.to, insert: cleared },
        range: EditorSelection.range(startLine.from, startLine.from + cleared.length),
      };
    })
  );
  view.focus();
}

function insertCodeBlock(view: EditorView) {
  wrapSelection(view, "```\n", "\n```", "code");
}

function insertLink(view: EditorView) {
  view.dispatch(
    view.state.changeByRange((range) => {
      const label = range.empty ? "link text" : view.state.sliceDoc(range.from, range.to);
      const url = "https://";
      const prefix = `[${label}](`;
      const insert = prefix + url + ")";
      const urlStart = range.from + prefix.length;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(urlStart, urlStart + url.length),
      };
    })
  );
  view.focus();
}

function handleBlockTypeChange(view: EditorView, value: string) {
  switch (value) {
    case "title":
      prefixLines(view, "# ");
      break;
    case "blockquote":
      prefixLines(view, "> ");
      break;
    case "code":
      insertCodeBlock(view);
      break;
    case "link":
      insertLink(view);
      break;
    default:
      clearLinePrefix(view);
  }
}

export interface CollabEditorHandle {
  hasSelection(): boolean;
  removeSelection(): void;
  replaceSelection(text: string): void;
  appendText(text: string): void;
  setContent(text: string): void;
  focus(): void;
}

interface Collaborator {
  id: string;
  name: string;
}

interface CollabTextEditorProps {
  contractId: string;
  /** The contract's last-saved content: shown read-only when the room refuses this person. */
  initialContent: string;
  collaborator: Collaborator;
  onContentChange: (content: string) => void;
  /** Lets the page know whether edits are being saved by the room (live) or must be saved by hand. */
  onStatusChange?: (status: CollabStatus) => void;
}

const STATUS_LABEL: Record<CollabStatus, string> = {
  connecting: "Connecting…",
  live: "Live",
  reconnecting: "Reconnecting…",
  denied: "View only",
  closed: "Disconnected",
};

export const CollabTextEditor = forwardRef<CollabEditorHandle, CollabTextEditorProps>(
  function CollabTextEditor({ contractId, initialContent, collaborator, onContentChange, onStatusChange }, ref) {
    const [mode, setMode] = useState<"write" | "preview">("write");
    const [docText, setDocText] = useState("");
    const [status, setStatus] = useState<CollabStatus>("connecting");
    // The text comes from the server: typing before the first sync would land in an empty document.
    const [synced, setSynced] = useState(false);
    const [peers, setPeers] = useState<CollabUser[]>([]);

    const editorParentRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const connectionRef = useRef<ReturnType<typeof createCollabConnection> | null>(null);

    // One CRDT connection per contract for the lifetime of this component —
    // independent of write/preview mode so switching tabs never drops sync.
    useEffect(() => {
      const connection = createCollabConnection(contractId);
      connectionRef.current = connection;
      const color = cursorColorFor(collaborator.id);
      connection.awareness.setLocalStateField("user", {
        id: collaborator.id,
        name: collaborator.name,
        color,
        colorLight: `${color}33`, // the selection highlight y-codemirror draws for this person
      } satisfies CollabUser);

      const ytext = connection.doc.getText("content");
      const syncText = () => {
        const value = ytext.toString();
        setDocText(value);
        onContentChange(value);
      };
      ytext.observe(syncText);

      // Everyone else in the document, once each (a person may have it open in several tabs).
      const syncPeers = () => {
        const byId = new Map<string, CollabUser>();
        for (const [clientId, state] of connection.awareness.getStates()) {
          const user = state.user as CollabUser | undefined;
          if (clientId === connection.awareness.clientID || !user?.name) continue;
          if (user.id !== collaborator.id) byId.set(user.id ?? String(clientId), user);
        }
        setPeers([...byId.values()]);
      };
      connection.awareness.on("change", syncPeers);

      const unsubscribeStatus = connection.onStatus((next) => {
        setStatus(next);
        if (next === "live") setSynced(true);
        onStatusChange?.(next);
      });

      connection.connect();

      return () => {
        unsubscribeStatus();
        connection.awareness.off("change", syncPeers);
        ytext.unobserve(syncText);
        connection.disconnect();
        connectionRef.current = null;
        setSynced(false);
        setPeers([]);
      };
      // contractId is the only thing that should ever tear down and
      // reopen this room's connection — collaborator identity is stable
      // for a logged-in session.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [contractId]);

    // The CodeMirror view itself: mounted only in write mode with write
    // access, and rebuilt if either flips — everything it renders (sync,
    // remote cursors) comes from the same long-lived Y.Doc/awareness above,
    // so a remount here never loses or duplicates content.
    useEffect(() => {
      const connection = connectionRef.current;
      if (mode !== "write" || status === "denied" || !synced || !editorParentRef.current || !connection) {
        return;
      }
      const ytext = connection.doc.getText("content");
      const view = new EditorView({
        parent: editorParentRef.current,
        state: EditorState.create({
          doc: ytext.toString(),
          extensions: [
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            markdown(),
            EditorView.lineWrapping,
            yCollab(ytext, connection.awareness, { undoManager: false }),
            EditorView.theme({
              "&": { fontSize: "0.875rem" },
              "&.cm-focused": { outline: "none" },
              // Extra room on top so a name label over the first line isn't cut off.
              ".cm-content": { fontFamily: "inherit", padding: "1.5rem 0.75rem 0.75rem" },
              ".cm-scroller": { fontFamily: "inherit", overflow: "auto" },
              // Others' cursors (y-codemirror): by default a black hairline whose name only shows on hover.
              // Here: a 2px caret in the person's colour, always labelled with their name.
              ".cm-ySelectionCaret": {
                borderLeft: "none",
                borderRight: "none",
                padding: "0 1px",
                marginLeft: "-1px",
                marginRight: "-1px",
              },
              ".cm-ySelectionCaretDot": { display: "none" },
              ".cm-ySelectionInfo": {
                opacity: 1,
                top: "-1.4em",
                left: "-1px",
                padding: "1px 5px",
                borderRadius: "4px 4px 4px 0",
                fontFamily: "inherit",
                fontSize: "0.7rem",
                fontWeight: "600",
                lineHeight: "1.3",
                pointerEvents: "none",
              },
            }),
          ],
        }),
      });
      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
    }, [mode, status === "denied", synced]); // eslint-disable-line react-hooks/exhaustive-deps

    useImperativeHandle(
      ref,
      () => ({
        hasSelection() {
          const view = viewRef.current;
          if (!view) return false;
          const { from, to } = view.state.selection.main;
          return to > from;
        },
        removeSelection() {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          view.dispatch({ changes: { from, to, insert: "" } });
          view.focus();
        },
        replaceSelection(text) {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: text },
            selection: EditorSelection.range(from, from + text.length),
          });
          view.focus();
        },
        appendText(text) {
          // Falls back to editing the Y.Text directly (instead of going
          // through the CodeMirror view) when there's no mounted view to
          // dispatch a transaction against — e.g. called from Preview mode,
          // where the view is intentionally unmounted. yCollab's own sync
          // plugin picks up the change the next time Write mode mounts.
          const view = viewRef.current;
          if (view) {
            const end = view.state.doc.length;
            const insert = (end > 0 ? "\n\n" : "") + text;
            view.dispatch({
              changes: { from: end, to: end, insert },
              selection: EditorSelection.cursor(end + insert.length),
              scrollIntoView: true,
            });
            view.focus();
            return;
          }
          const ytext = connectionRef.current?.doc.getText("content");
          if (!ytext) return;
          const end = ytext.length;
          ytext.insert(end, (end > 0 ? "\n\n" : "") + text);
        },
        setContent(text) {
          const view = viewRef.current;
          if (view) {
            view.dispatch({
              changes: { from: 0, to: view.state.doc.length, insert: text },
            });
            view.focus();
            return;
          }
          const ytext = connectionRef.current?.doc.getText("content");
          if (!ytext) return;
          ytext.delete(0, ytext.length);
          ytext.insert(0, text);
        },
        focus() {
          viewRef.current?.focus();
        },
      }),
      []
    );

    const wordCount = docText.split(/\s+/).filter((word) => word.length > 0).length;
    const charCount = docText.length;
    const toolbarDisabled = mode !== "write" || status === "denied" || !viewRef.current;

    return (
      <div className="p-3 border rounded-xl shadow-island bg-card">
        <div className="flex items-center gap-2 flex-wrap mb-2">
          <SegmentedControl
            aria-label="Editor mode"
            selectedKeys={[mode]}
            onSelectionChange={(keys) => {
              const next = [...keys][0];
              if (next === "write" || next === "preview") setMode(next);
            }}
          >
            <SegmentedControlItem id="write">Write</SegmentedControlItem>
            <SegmentedControlItem id="preview">Preview</SegmentedControlItem>
          </SegmentedControl>

          {mode === "write" && (
            <>
              <div className="w-px h-6 bg-border" />
              <Button type="button" variant="outline" size="sm" title="Bold" disabled={toolbarDisabled}
                onClick={() => viewRef.current && wrapSelection(viewRef.current, "**", "**", "bold text")}>
                <TextBIcon className="size-4" />
              </Button>
              <Button type="button" variant="outline" size="sm" title="Italic" disabled={toolbarDisabled}
                onClick={() => viewRef.current && wrapSelection(viewRef.current, "*", "*", "italic text")}>
                <TextItalicIcon className="size-4" />
              </Button>
              <Button type="button" variant="outline" size="sm" title="Underline" disabled={toolbarDisabled}
                onClick={() => viewRef.current && wrapSelection(viewRef.current, "<u>", "</u>", "underlined text")}>
                <TextUnderlineIcon className="size-4" />
              </Button>
              <div className="w-px h-6 bg-border" />
              <Button type="button" variant="outline" size="sm" title="List" disabled={toolbarDisabled}
                onClick={() => viewRef.current && prefixLines(viewRef.current, "- ")}>
                <ListBulletsIcon className="size-4" />
              </Button>
              <div className="w-px h-6 bg-border" />
              <Select
                aria-label="Block type"
                selectedKey="paragraph"
                onSelectionChange={(key) => {
                  const value = String(key);
                  viewRef.current && handleBlockTypeChange(viewRef.current, value);
                }}
                isDisabled={toolbarDisabled}
                placeholder="Select a template"
                triggerClassName="bg-muted/80"
              >
                <SelectItem id="title">Title</SelectItem>
                <SelectItem id="paragraph" textValue="Paragraph">
                  <ParagraphIcon /> Paragraph
                </SelectItem>
                <SelectItem id="blockquote" textValue="Blockquote">
                  <QuotesIcon /> Blockquote
                </SelectItem>
                <SelectItem id="code" textValue="Code">
                  <CodeIcon /> Code
                </SelectItem>
                <SelectItem id="link" textValue="Link">
                  <LinkSimpleIcon /> Link
                </SelectItem>
              </Select>
            </>
          )}

          <span className="text-xs text-muted-foreground ml-auto flex items-center gap-3">
            {peers.length > 0 && <PresenceBar peers={peers} />}
            <span
              className={cn(
                "inline-flex items-center gap-1",
                status === "live" && "text-green-600",
                status === "denied" && "text-destructive",
                (status === "connecting" || status === "reconnecting") && "text-amber-600"
              )}
            >
              {(status === "connecting" || status === "reconnecting") && (
                <CircleNotchIcon className="size-3 animate-spin" />
              )}
              {status === "denied" && <WarningCircleIcon className="size-3" />}
              {STATUS_LABEL[status]}
            </span>
            {wordCount} words • {charCount} characters
          </span>
        </div>

        {mode === "write" ? (
          status === "denied" ? (
            <div className="min-h-[250px] h-[calc(95vh-30.5rem)] overflow-y-auto rounded-md border border-border bg-muted/50 p-4 text-sm whitespace-pre-wrap opacity-80">
              {initialContent || "You don't have permission to edit this contract."}
            </div>
          ) : (
            <div className="relative">
              <div
                ref={editorParentRef}
                className="min-h-[250px] h-[calc(95vh-30.5rem)] overflow-y-auto rounded-md border border-border bg-muted/80 [&_.cm-editor]:h-full [&_.cm-editor]:outline-none"
              />
              {!synced && (
                <div
                  aria-busy="true"
                  className="absolute inset-0 flex items-center justify-center gap-2 rounded-md text-sm text-muted-foreground"
                >
                  <CircleNotchIcon className="size-4 animate-spin" />
                  Opening the shared document…
                </div>
              )}
            </div>
          )
        ) : (
          <div className="min-h-[250px] h-[calc(95vh-30.5rem)] overflow-y-auto rounded-md border border-border bg-muted/80 p-4">
            <MarkdownPreview content={status === "denied" ? initialContent : docText} />
          </div>
        )}
      </div>
    );
  }
);

/** Who else is editing right now: their initials in their cursor colour, and their names. */
function PresenceBar({ peers }: { peers: CollabUser[] }) {
  const names = peers.map((p) => p.name);
  const label =
    names.length === 1
      ? `${names[0]} is editing`
      : names.length === 2
        ? `${names[0]} and ${names[1]} are editing`
        : `${names[0]} and ${names.length - 1} others are editing`;
  return (
    <span className="flex items-center gap-2" title={names.join(", ")}>
      <span className="flex -space-x-1.5" aria-hidden>
        {peers.slice(0, 4).map((peer) => (
          <span
            key={peer.id}
            className="inline-flex size-6 items-center justify-center rounded-full text-[10px] font-semibold text-white ring-2 ring-card"
            style={{ backgroundColor: peer.color }}
          >
            {peer.name.trim().charAt(0).toUpperCase() || "?"}
          </span>
        ))}
      </span>
      <span className="text-foreground/80">{label}</span>
    </span>
  );
}
