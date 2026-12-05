import * as Y from "yjs";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { BASE_URL } from "@/actions/api";

export type CollabStatus =
  | "connecting"
  | "live"
  | "reconnecting"
  | "denied"
  | "closed";

export interface CollabConnection {
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  connect(): void;
  disconnect(): void;
  onStatus(listener: (status: CollabStatus, code?: number) => void): () => void;
  /** Resolves once everything typed so far has left for the server (before asking it to save). */
  whenSent(): Promise<void>;
}

/** What each person shares about themselves (awareness): read by the presence bar and the cursor labels. */
export interface CollabUser {
  id: string;
  name: string;
  color: string;
  colorLight: string;
}

// The Yjs WebSocket protocol (FR-COL-02), as the server in apps/server/src/app/modules/collab speaks it.
const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
// The server closes with these when this person can't edit: signed out, not allowed, or no such contract.
const DENIED_CODES = new Set([4401, 4403, 4404]);
const RETRY_MS = [1000, 2000, 5000, 10000];

function collabUrl(contractId: string): string {
  // The API's address may be relative (production: "/api" on the app's own host) or absolute (dev: :8000), and
  // may have a path: resolve it against the page, then add ours after its path.
  const url = new URL(BASE_URL, window.location.origin);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/contracts/${contractId}/collab`;
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/**
 * The live connection to a contract's room: a Y.Doc whose "content" text is shared with everyone editing it,
 * and their presence. The server holds the text: nothing is seeded locally. Reconnects on its own, resyncing
 * whatever was typed while offline (Yjs merges it). Status: "live" once the first sync is done.
 */
export function createCollabConnection(contractId: string): CollabConnection {
  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  const listeners = new Set<(status: CollabStatus, code?: number) => void>();
  let status: CollabStatus = "connecting";
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (next: CollabStatus, code?: number) => {
    status = next;
    listeners.forEach((l) => l(next, code));
  };

  const send = (encoder: encoding.Encoder) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(encoding.toUint8Array(encoder));
  };

  // Local edits and presence go out; what came from the server (origin: the socket) doesn't go back.
  const onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === socket) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    send(encoder);
  };
  const onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ) => {
    if (origin === socket) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed])
    );
    send(encoder);
  };
  doc.on("update", onDocUpdate);
  awareness.on("update", onAwarenessUpdate);

  // Others' presence is dropped when the connection is, so no stale cursors linger.
  const forgetOthers = () => {
    const others = [...awareness.getStates().keys()].filter((id) => id !== doc.clientID);
    awarenessProtocol.removeAwarenessStates(awareness, others, socket);
  };

  const open = () => {
    const ws = new WebSocket(collabUrl(contractId));
    ws.binaryType = "arraybuffer";
    socket = ws;

    ws.onopen = () => {
      const sync = encoding.createEncoder();
      encoding.writeVarUint(sync, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(sync, doc);
      send(sync);
      if (awareness.getLocalState() !== null) {
        const presence = encoding.createEncoder();
        encoding.writeVarUint(presence, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(presence, awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]));
        send(presence);
      }
    };

    ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      const decoder = decoding.createDecoder(new Uint8Array(event.data));
      const kind = decoding.readVarUint(decoder);
      if (kind === MESSAGE_SYNC) {
        const reply = encoding.createEncoder();
        encoding.writeVarUint(reply, MESSAGE_SYNC);
        const step = syncProtocol.readSyncMessage(decoder, reply, doc, ws);
        if (encoding.length(reply) > 1) send(reply);
        if (step === syncProtocol.messageYjsSyncStep2 && status !== "live") {
          attempt = 0;
          setStatus("live");
        }
      } else if (kind === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), ws);
      }
    };

    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      forgetOthers();
      if (stopped) return setStatus("closed");
      if (DENIED_CODES.has(event.code)) return setStatus("denied", event.code);
      setStatus("reconnecting", event.code);
      retryTimer = setTimeout(open, RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)]);
    };
  };

  // Closing the tab: tell the others we left instead of letting our cursor time out.
  const onPageHide = () => awarenessProtocol.removeAwarenessStates(awareness, [doc.clientID], "local");

  return {
    doc,
    awareness,
    connect() {
      stopped = false;
      setStatus("connecting");
      window.addEventListener("pagehide", onPageHide);
      open();
    },
    disconnect() {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("pagehide", onPageHide);
      awarenessProtocol.removeAwarenessStates(awareness, [doc.clientID], "local"); // sent before closing
      const ws = socket;
      socket = null;
      ws?.close(1000);
      doc.off("update", onDocUpdate);
      awareness.off("update", onAwarenessUpdate);
      awareness.destroy();
      doc.destroy();
      setStatus("closed");
    },
    onStatus(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async whenSent() {
      for (let i = 0; i < 40 && socket && socket.bufferedAmount > 0; i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
    },
  };
}

/**
 * Pair each connected user with a stable, distinct cursor color derived
 * from their user id — same id always maps to the same color, so "the
 * blue cursor" stays meaningful across sessions.
 */
const CURSOR_COLORS = [
  "#b45309",
  "#0d9488",
  "#4f46e5",
  "#be185d",
  "#15803d",
  "#c2410c",
  "#0369a1",
  "#7e22ce",
];

export function cursorColorFor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) | 0;
  }
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
}
