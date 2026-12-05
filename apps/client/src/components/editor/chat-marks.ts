import { Extension } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { blocks, pattern } from "./key-fact-highlights";

/**
 * FR-AI-13: what the chat marks in the document beside it. Set with chatMarksKey (a transaction meta) whenever the
 * chat changes; kept in place as the document changes (people and the assistant typing).
 *
 * - referenced: the passage the user selected and asked about
 * - proposed: an edit waiting for a decision, with a ghost of the new words after it
 * - focus: the proposal the pointer is on (scrolled into view)
 * - applied: words the assistant just wrote, flashed green
 */
export type ChatMarkKind = "referenced" | "proposed" | "focus" | "applied";

export interface ChatMark {
  text: string;
  kind: ChatMarkKind;
  id?: string;
  /** For a proposed edit: the words that would replace the passage, or follow it (insert). */
  ghost?: string;
  insert?: boolean;
}

export const chatMarksKey = new PluginKey<{ marks: ChatMark[]; set: DecorationSet }>("chatMarks");

/** Where the words are: the whole text in one block, else its first line (a passage may span paragraphs). */
function locate(doc: PMNode, text: string): { from: number; to: number } | null {
  const all = blocks(doc);
  for (const candidate of [text, text.split("\n").find((l) => l.trim()) ?? ""]) {
    const re = pattern(candidate.replace(/^#{1,6}\s+/gm, ""));
    const hit = re && all.map((b) => ({ b, m: re.exec(b.text) })).find((x) => x.m);
    if (hit && hit.m) {
      return { from: hit.b.at[hit.m.index], to: hit.b.at[hit.m.index + hit.m[0].length - 1] + 1 };
    }
  }
  return null;
}

function build(doc: PMNode, marks: ChatMark[]): DecorationSet {
  const found: Decoration[] = [];
  for (const mark of marks) {
    const at = mark.text.trim() ? locate(doc, mark.text) : null;
    if (!at) continue;
    found.push(Decoration.inline(at.from, at.to, {
      class: `chat-mark chat-mark-${mark.kind}${mark.insert ? " chat-mark-anchor" : ""}`,
      ...(mark.id ? { "data-chat-mark": mark.id } : {}),
    }));
    if (mark.ghost && (mark.kind === "proposed" || mark.kind === "focus")) {
      const ghost = mark.ghost;
      found.push(Decoration.widget(at.to, () => {
        const span = document.createElement("span");
        span.className = `chat-mark-ghost${mark.insert ? " chat-mark-ghost-insert" : ""}`;
        span.textContent = mark.insert ? ghost : ` ${ghost}`;
        span.setAttribute("aria-hidden", "true");
        return span;
      }, { side: 1, key: `ghost-${mark.id}-${ghost.length}` }));
    }
  }
  return DecorationSet.create(doc, found);
}

export const ChatMarks = Extension.create({
  name: "chatMarks",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: chatMarksKey,
        state: {
          init: () => ({ marks: [] as ChatMark[], set: DecorationSet.empty }),
          apply(tr, value, _old, state) {
            const next = tr.getMeta(chatMarksKey) as ChatMark[] | undefined;
            if (next) return { marks: next, set: build(state.doc, next) };
            if (tr.docChanged) return { marks: value.marks, set: build(state.doc, value.marks) };
            return value;
          },
        },
        props: { decorations: (state) => chatMarksKey.getState(state)?.set },
      }),
    ];
  },
});
