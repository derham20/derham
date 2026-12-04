import { Extension } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** A key fact to mark in the document: its words, as found in the contract's text. */
export interface Highlight {
  key: string;
  label: string;
  text: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The words as a pattern that tolerates different spacing and line breaks (the text and the document may differ). */
export function pattern(text: string): RegExp | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length ? new RegExp(words.map(escape).join("\\s+")) : null;
}

/** Each text block's text, with the document position of every character (a line break counts as a space). */
export function blocks(doc: PMNode): { text: string; at: number[] }[] {
  const out: { text: string; at: number[] }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const at: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i++) at.push(pos + 1 + offset + i);
        text += child.text;
      } else {
        at.push(pos + 1 + offset);
        text += " ";
      }
    });
    out.push({ text, at });
    return false;
  });
  return out;
}

function decorations(doc: PMNode, highlights: Highlight[]): DecorationSet {
  const all = blocks(doc);
  const found: Decoration[] = [];
  highlights.forEach((h, i) => {
    // The whole excerpt in one block; else its first line (an excerpt may run over two paragraphs).
    for (const candidate of [h.text, h.text.split("\n")[0]]) {
      const re = pattern(candidate);
      const hit = re && all.map((b) => ({ b, m: re.exec(b.text) })).find((x) => x.m);
      if (hit && hit.m) {
        const from = hit.b.at[hit.m.index];
        const to = hit.b.at[hit.m.index + hit.m[0].length - 1] + 1;
        found.push(Decoration.inline(from, to, {
          class: "key-fact",
          "data-key-fact": h.key,
          title: h.label,
          style: `animation-delay: ${i * 140}ms`,
        }));
        return;
      }
    }
  });
  return DecorationSet.create(doc, found);
}

/**
 * Marks the document's key facts where they are (read-only view): one after the other as the page opens, each
 * labelled with what it is. The key facts strip scrolls to a mark by its data-key-fact.
 */
export const KeyFactHighlights = Extension.create<{ highlights: Highlight[] }>({
  name: "keyFactHighlights",
  addOptions() {
    return { highlights: [] };
  },
  addProseMirrorPlugins() {
    const { highlights } = this.options;
    return [
      new Plugin({
        key: new PluginKey("keyFactHighlights"),
        props: { decorations: (state) => (highlights.length ? decorations(state.doc, highlights) : null) },
      }),
    ];
  },
});
