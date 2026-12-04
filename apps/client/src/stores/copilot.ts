import { create } from "zustand";
import type { EditProposal } from "@/actions/copilot";

/**
 * FR-AI-13: what the chat and the document preview beside it share. The chat tells the preview which proposals to
 * show and which one is being typed; the preview tells the chat what the user selected and asked about.
 */
interface CopilotState {
  /** The proposals in the conversation on screen (their targets are marked in the preview). */
  proposals: EditProposal[];
  /** The one the pointer is on: emphasized and scrolled into view. */
  focusId: string | null;
  /** The one the assistant is typing into the document right now. */
  typingId: string | null;
  /** Words just written, flashed green for a moment. */
  applied: { id: string; text: string }[];
  /** The passage selected in the preview, kept marked while the assistant works on it. */
  selection: string | null;
  /** A message from the preview's selection actions: sent at once, or put in the box to finish (id: each is new). */
  outbox: { id: number; text: string; send: boolean } | null;

  setProposals: (proposals: EditProposal[]) => void;
  setFocus: (id: string | null) => void;
  setTyping: (id: string | null) => void;
  flashApplied: (id: string, text: string) => void;
  setSelection: (text: string | null) => void;
  ask: (text: string, send?: boolean) => void;
  takeOutbox: () => { id: number; text: string; send: boolean } | null;
  reset: () => void;
}

const APPLIED_MS = 2600;

export const useCopilot = create<CopilotState>((set, get) => ({
  proposals: [],
  focusId: null,
  typingId: null,
  applied: [],
  selection: null,
  outbox: null,

  setProposals: (proposals) => set({ proposals }),
  setFocus: (focusId) => set({ focusId }),
  setTyping: (typingId) => set({ typingId }),
  flashApplied: (id, text) => {
    set((s) => ({ applied: [...s.applied.filter((a) => a.id !== id), { id, text }] }));
    setTimeout(() => set((s) => ({ applied: s.applied.filter((a) => a.id !== id) })), APPLIED_MS);
  },
  setSelection: (selection) => set({ selection }),
  ask: (text, send = true) => set({ outbox: { id: Date.now(), text, send } }),
  takeOutbox: () => {
    const message = get().outbox;
    if (message) set({ outbox: null });
    return message;
  },
  reset: () => set({ proposals: [], focusId: null, typingId: null, applied: [], selection: null, outbox: null }),
}));
