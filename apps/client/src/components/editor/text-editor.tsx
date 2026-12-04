import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectItem } from "@/components/base/select/select";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { CodeIcon, LinkSimpleIcon, ListBulletsIcon, ParagraphIcon, QuotesIcon, TextBIcon, TextItalicIcon, TextUnderlineIcon } from "@phosphor-icons/react";
import { MarkdownPreview } from "@/components/editor/markdown-preview";

interface TextEditorProps {
  content: string;
  onContentChange: (content: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function TextEditor({
  content,
  onContentChange,
  textareaRef,
}: TextEditorProps) {
  const [mode, setMode] = useState<"write" | "preview">("write");

  const wordCount = content
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
  const charCount = content.length;

  const applySelectionUpdate = (
    newContent: string,
    selStart: number,
    selEnd: number
  ) => {
    onContentChange(newContent);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(selStart, selEnd);
    });
  };

  const wrapSelection = (before: string, after: string, placeholder: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const hasSelection = end > start;
    const selected = hasSelection ? content.slice(start, end) : placeholder;

    const newContent =
      content.slice(0, start) + before + selected + after + content.slice(end);
    const selStart = start + before.length;
    applySelectionUpdate(newContent, selStart, selStart + selected.length);
  };

  const getLineRange = (start: number, end: number) => {
    const lineStart = content.lastIndexOf("\n", start - 1) + 1;
    const nextBreak = content.indexOf("\n", end);
    const lineEnd = nextBreak === -1 ? content.length : nextBreak;
    return { lineStart, lineEnd };
  };

  const prefixLines = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const { lineStart, lineEnd } = getLineRange(start, end);
    const block = content.slice(lineStart, lineEnd);
    const prefixed = block
      .split("\n")
      .map((line) => (line.startsWith(prefix) ? line : prefix + line))
      .join("\n");

    const newContent = content.slice(0, lineStart) + prefixed + content.slice(lineEnd);
    const delta = prefixed.length - block.length;
    applySelectionUpdate(newContent, lineStart, lineEnd + delta);
  };

  const clearLinePrefix = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const { lineStart, lineEnd } = getLineRange(start, end);
    const block = content.slice(lineStart, lineEnd);
    const cleared = block
      .split("\n")
      .map((line) => line.replace(/^(#{1,6}\s+|>\s+|-\s+)/, ""))
      .join("\n");

    const newContent = content.slice(0, lineStart) + cleared + content.slice(lineEnd);
    applySelectionUpdate(newContent, lineStart, lineStart + cleared.length);
  };

  const insertCodeBlock = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const hasSelection = end > start;
    const selected = hasSelection ? content.slice(start, end) : "code";
    const before = "```\n";
    const after = "\n```";

    const newContent =
      content.slice(0, start) + before + selected + after + content.slice(end);
    const selStart = start + before.length;
    applySelectionUpdate(newContent, selStart, selStart + selected.length);
  };

  const insertLink = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const hasSelection = end > start;
    const label = hasSelection ? content.slice(start, end) : "link text";
    const prefix = `[${label}](`;
    const url = "https://";

    const newContent = content.slice(0, start) + prefix + url + ")" + content.slice(end);
    const urlStart = start + prefix.length;
    applySelectionUpdate(newContent, urlStart, urlStart + url.length);
  };

  const handleBlockTypeChange = (value: string) => {
    switch (value) {
      case "title":
        prefixLines("# ");
        break;
      case "blockquote":
        prefixLines("> ");
        break;
      case "code":
        insertCodeBlock();
        break;
      case "link":
        insertLink();
        break;
      default:
        clearLinePrefix();
    }
  };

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
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Bold"
              onClick={() => wrapSelection("**", "**", "bold text")}
            >
              <TextBIcon className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Italic"
              onClick={() => wrapSelection("*", "*", "italic text")}
            >
              <TextItalicIcon className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Underline"
              onClick={() => wrapSelection("<u>", "</u>", "underlined text")}
            >
              <TextUnderlineIcon className="size-4" />
            </Button>
            <div className="w-px h-6 bg-border" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="List"
              onClick={() => prefixLines("- ")}
            >
              <ListBulletsIcon className="size-4" />
            </Button>
            <div className="w-px h-6 bg-border" />
            <Select
              aria-label="Block type"
              selectedKey="paragraph"
              onSelectionChange={(key) => handleBlockTypeChange(String(key))}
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

        <span className="text-xs text-muted-foreground ml-auto">
          {wordCount} words • {charCount} characters
        </span>
      </div>

      {mode === "write" ? (
        <Textarea
          ref={textareaRef}
          placeholder="Start drafting your contract... type more to get Ai suggestions"
          value={content}
          onChange={(e) => onContentChange(e.target.value)}
          className="min-h-[250px] h-[calc(95vh-30.5rem)] text-sm border-border focus-visible:ring-0 focus:border-border ring-0! bg-muted/80!"
        />
      ) : (
        <div className="min-h-[250px] h-[calc(95vh-30.5rem)] overflow-y-auto rounded-md border border-border bg-muted/80 p-4">
          <MarkdownPreview content={content} />
        </div>
      )}
    </div>
  );
}
