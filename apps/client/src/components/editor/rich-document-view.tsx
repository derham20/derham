import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { richExtensions, type RichDoc } from "./rich-extensions";
import { KeyFactHighlights, type Highlight } from "./key-fact-highlights";

/**
 * A contract's formatted document, read-only: its fonts, sizes, colours, alignment, lists and tables as uploaded
 * or edited. Rendered through the editor's schema, so it only ever shows what that schema allows.
 */
export function RichDocumentView({
  doc, contractId, highlights = [], className,
}: {
  doc: RichDoc;
  contractId: string;
  /** Key facts to mark where they are, one after the other. */
  highlights?: Highlight[];
  className?: string;
}) {
  const marks = JSON.stringify(highlights);
  const editor = useEditor({
    editable: false,
    textDirection: "auto", // Arabic paragraphs right to left, French and English left to right
    extensions: [...richExtensions({ collaborative: false, contractId }), KeyFactHighlights.configure({ highlights })],
    content: doc,
    editorProps: { attributes: { class: "rich-doc" } },
  }, [contractId, marks]);

  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.commands.setContent(doc, { emitUpdate: false });
  }, [editor, doc]);

  return <EditorContent editor={editor} className={cn("min-w-0", className)} />;
}
