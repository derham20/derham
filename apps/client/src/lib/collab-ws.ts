import * as Y from "yjs";
import * as awarenessProtocol from "y-protocols/awareness";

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
}

/**
 * Local-only stand-in for the old collab-room WebSocket client (no backend):
 * a Y.Doc seeded with the contract's saved content, always "live", no peers.
 */
export function createCollabConnection(initialContent: string): CollabConnection {
  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  const listeners = new Set<(status: CollabStatus, code?: number) => void>();
  const emit = (status: CollabStatus) => listeners.forEach((l) => l(status));

  return {
    doc,
    awareness,
    connect() {
      const text = doc.getText("content");
      if (text.length === 0 && initialContent) text.insert(0, initialContent);
      emit("live");
    },
    disconnect() {
      awareness.destroy();
      emit("closed");
    },
    onStatus(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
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
