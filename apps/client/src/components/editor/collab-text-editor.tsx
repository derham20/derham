import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { marked } from "marked";
import { CircleNotchIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import {
  createCollabConnection,
  cursorColorFor,
  type CollabConnection,
  type CollabStatus,
  type CollabUser,
} from "@/lib/collab-ws";
import { RichDocumentView } from "./rich-document-view";
import { richExtensions, textToContent, type RichDoc } from "./rich-extensions";
import { RichToolbar } from "./rich-toolbar";

// FR-COL-02: the contract's formatted document (fonts, sizes, colours, alignment, lists, tables), edited live with
// everyone who has it open. The text lives in the room's shared Yjs document ("document" fragment), which the server
// saves in batches; the editor (TipTap) reads and writes it through its Collaboration extension.

export interface CollabEditorHandle {
  hasSelection(): boolean;
  removeSelection(): void;
  replaceSelection(text: string): void;
  appendText(text: string): void;
  /** Replaces the whole document with Markdown (a template). */
  setContent(markdown: string): void;
  /** The document as it is now; null before the editor is ready. */
  getDoc(): RichDoc | null;
  /** Resolves once everything typed has reached the server's room (before asking it to save now). */
  flushPending(): Promise<void>;
  focus(): void;
}

interface Collaborator {
  id: string;
  name: string;
}

interface CollabTextEditorProps {
  contractId: string;
  /** The contract's last-saved document: shown read-only when the room refuses this person. */
  initialDoc: RichDoc;
  collaborator: Collaborator;
  /** The document's text, as it changes (for word counts and AI suggestions). */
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

const textOf = (editor: Editor) => editor.getText({ blockSeparator: "\n\n" });

export const CollabTextEditor = forwardRef<CollabEditorHandle, CollabTextEditorProps>(
  function CollabTextEditor({ contractId, initialDoc, collaborator, onContentChange, onStatusChange }, ref) {
    const [status, setStatus] = useState<CollabStatus>("connecting");
    // The document comes from the server: typing before the first sync would land in an empty one.
    const [synced, setSynced] = useState(false);
    const [peers, setPeers] = useState<CollabUser[]>([]);
    const [connection, setConnection] = useState<CollabConnection | null>(null);
    const [docText, setDocText] = useState("");
    const editorRef = useRef<Editor | null>(null);
    const connectionRef = useRef<CollabConnection | null>(null);
    connectionRef.current = connection;

    // One connection per contract for the lifetime of this component.
    useEffect(() => {
      const conn = createCollabConnection(contractId);

      // Everyone else in the document, once each (a person may have it open in several tabs).
      const syncPeers = () => {
        const byId = new Map<string, CollabUser>();
        for (const [clientId, state] of conn.awareness.getStates()) {
          const user = state.user as CollabUser | undefined;
          if (clientId === conn.awareness.clientID || !user?.name) continue;
          if (user.id !== collaborator.id) byId.set(user.id ?? String(clientId), user);
        }
        setPeers([...byId.values()]);
      };
      conn.awareness.on("change", syncPeers);
      const unsubscribeStatus = conn.onStatus((next) => {
        setStatus(next);
        if (next === "live") setSynced(true);
        onStatusChange?.(next);
      });
      conn.connect();
      setConnection(conn);

      return () => {
        unsubscribeStatus();
        conn.awareness.off("change", syncPeers);
        conn.disconnect();
        setConnection(null);
        setSynced(false);
        setPeers([]);
      };
      // contractId alone reopens the room: the collaborator is stable for a signed-in session.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [contractId]);

    useImperativeHandle(
      ref,
      () => ({
        hasSelection() {
          return !!editorRef.current && !editorRef.current.state.selection.empty;
        },
        removeSelection() {
          editorRef.current?.chain().focus().deleteSelection().run();
        },
        replaceSelection(text) {
          editorRef.current?.chain().focus().insertContent(textToContent(text)).run();
        },
        appendText(text) {
          const editor = editorRef.current;
          if (!editor) return;
          const paragraphs = textToContent(text.includes("\n\n") ? text : `${text}\n\n`);
          editor.chain().focus("end").insertContentAt(editor.state.doc.content.size, paragraphs).run();
        },
        setContent(markdown) {
          // Parsed by the editor's schema: only what it allows is kept.
          editorRef.current?.chain().focus().setContent(marked.parse(markdown, { async: false })).run();
        },
        focus() {
          editorRef.current?.commands.focus();
        },
        getDoc() {
          return editorRef.current?.getJSON() ?? null;
        },
        async flushPending() {
          await connectionRef.current?.whenSent();
        },
      }),
      []
    );

    const wordCount = docText.split(/\s+/).filter((word) => word.length > 0).length;

    return (
      <div className="p-3 border rounded-xl shadow-island bg-card">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {peers.length > 0 && <PresenceBar peers={peers} />}
          <span className="ms-auto flex items-center gap-3">
            <span
              className={cn(
                "inline-flex items-center gap-1",
                status === "live" && "text-green-700",
                status === "denied" && "text-destructive",
                (status === "connecting" || status === "reconnecting") && "text-amber-700"
              )}
            >
              {(status === "connecting" || status === "reconnecting") && <CircleNotchIcon className="size-3 animate-spin" />}
              {status === "denied" && <WarningCircleIcon className="size-3" />}
              {STATUS_LABEL[status]}
            </span>
            {wordCount} words • {docText.length} characters
          </span>
        </div>

        {status === "denied" ? (
          <div className="min-h-[250px] h-[calc(95vh-30.5rem)] overflow-y-auto rounded-md border border-border bg-muted/50 p-4 opacity-90">
            <RichDocumentView doc={initialDoc} contractId={contractId} />
          </div>
        ) : connection && synced ? (
          <LiveEditor
            contractId={contractId}
            connection={connection}
            collaborator={collaborator}
            onReady={(editor) => {
              editorRef.current = editor;
            }}
            onText={(text) => {
              setDocText(text);
              onContentChange(text);
            }}
          />
        ) : (
          <div
            aria-busy="true"
            className="flex min-h-[250px] h-[calc(95vh-30.5rem)] items-center justify-center gap-2 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground"
          >
            <CircleNotchIcon className="size-4 animate-spin" />
            Opening the shared document…
          </div>
        )}
      </div>
    );
  }
);

/** The editor on the room's shared document: mounted once the first sync is done. */
function LiveEditor({
  contractId, connection, collaborator, onReady, onText,
}: {
  contractId: string;
  connection: CollabConnection;
  collaborator: Collaborator;
  onReady: (editor: Editor | null) => void;
  onText: (text: string) => void;
}) {
  const color = cursorColorFor(collaborator.id);
  const editor = useEditor({
    extensions: [
      ...richExtensions({ collaborative: true, contractId }),
      Collaboration.configure({ document: connection.doc, field: "document" }),
      CollaborationCaret.configure({
        provider: { awareness: connection.awareness },
        // Read by the presence bar too (id: once per person across tabs).
        user: { id: collaborator.id, name: collaborator.name, color, colorLight: `${color}33` } satisfies CollabUser,
      }),
    ],
    // Each paragraph takes its direction from its own text: Arabic right to left, French left to right.
    textDirection: "auto",
    editorProps: { attributes: { class: "rich-doc min-h-full px-6 py-5", "aria-label": "Contract text" } },
    onCreate: ({ editor: e }) => {
      onReady(e);
      onText(textOf(e));
    },
    onUpdate: ({ editor: e }) => onText(textOf(e)),
    onDestroy: () => onReady(null),
  });

  if (!editor) return null;
  return (
    <>
      <div className="mb-2 rounded-lg border bg-muted/40 px-1.5 py-1">
        <RichToolbar editor={editor} contractId={contractId} />
      </div>
      <div className="min-h-[250px] h-[calc(95vh-33rem)] overflow-y-auto rounded-md border border-border bg-white paper">
        <EditorContent editor={editor} className="h-full [&_.ProseMirror]:h-full" />
      </div>
    </>
  );
}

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
