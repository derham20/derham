import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import type { Extensions, JSONContent } from "@tiptap/react";
import { BASE_URL } from "@/actions/api";

/**
 * Pictures (logos, stamps) live with their contract: the document says "images/<name>" and the browser loads it
 * from the API, at the contract's own address. Inline, so a logo follows its paragraph's alignment.
 */
function contractImage(contractId: string) {
  const prefix = `${BASE_URL}/contract/${contractId}/`;
  return Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        src: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const src = el.getAttribute("src") ?? "";
            return src.startsWith(prefix) ? src.slice(prefix.length) : src;
          },
          renderHTML: (attrs: { src?: string | null }) => ({
            src: attrs.src?.startsWith("images/") ? prefix + attrs.src : attrs.src,
          }),
        },
      };
    },
  }).configure({
    inline: true,
    allowBase64: false,
    resize: { enabled: true, alwaysPreserveAspectRatio: true, minWidth: 24, minHeight: 24 },
  });
}

/**
 * The formatted contract document's editor setup. It must allow exactly what the server keeps
 * (apps/server/src/app/modules/documents/richdoc.py): anything else would vanish on save. So no code
 * blocks or inline code, which the server doesn't store.
 *
 * `collaborative`: the shared document keeps the undo history (y-tiptap), so the editor's own is off.
 */
export function richExtensions({ collaborative, contractId }: { collaborative: boolean; contractId: string }): Extensions {
  return [
    StarterKit.configure({
      code: false,
      codeBlock: false,
      ...(collaborative ? { undoRedo: false } : {}),
      link: { openOnClick: false, autolink: true },
    }),
    TextStyleKit.configure({ lineHeight: false }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TableKit.configure({ table: { resizable: true } }),
    contractImage(contractId),
  ];
}

/** Text (Markdown-free: AI suggestions, a clause) as paragraphs to insert; one line stays inline. */
export function textToContent(text: string): JSONContent[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length <= 1) return [{ type: "text", text: text.trim() }].filter((n) => n.text);
  return paragraphs.map((p) => ({
    type: "paragraph",
    content: p.split("\n").flatMap((line, i) => [
      ...(i ? [{ type: "hardBreak" }] : []),
      ...(line ? [{ type: "text", text: line }] : []),
    ]),
  }));
}

/** A contract's document as the editor's JSON (its type, a node tree). */
export type RichDoc = JSONContent;
