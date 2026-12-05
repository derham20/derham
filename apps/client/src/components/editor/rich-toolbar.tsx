import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { contractActions } from "@/actions/contracts";
import { extractErrorMessage } from "@/actions/api";
import { type Editor, useEditorState } from "@tiptap/react";
import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  ColumnsPlusRightIcon,
  EraserIcon,
  HighlighterIcon,
  ImageSquareIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  RowsPlusBottomIcon,
  TableIcon,
  TextAlignCenterIcon,
  TextAlignJustifyIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextAUnderlineIcon,
  TextBIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { Select, SelectItem } from "@/components/base/select/select";
import { cn } from "@/lib/utils";

const BLOCKS = [
  { id: "paragraph", label: "Paragraph" },
  { id: "h1", label: "Heading 1" },
  { id: "h2", label: "Heading 2" },
  { id: "h3", label: "Heading 3" },
];
const FONTS = ["Arial", "Calibri", "Cambria", "Courier New", "Georgia", "Times New Roman", "Verdana", "Amiri"];
const SIZES = ["8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "16pt", "18pt", "20pt", "24pt", "28pt", "36pt"];
const DEFAULT = "default";

function ToolButton({
  label, active, disabled, onClick, children,
}: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the editor's selection: a toolbar click must not take the focus first.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-foreground/80 transition-colors",
        "hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-700/60",
        active && "bg-orange-500/15 text-orange-800"
      )}
    >
      {children}
    </button>
  );
}

function ColorButton({
  label, value, icon, onPick,
}: { label: string; value: string | undefined; icon: ReactNode; onPick: (color: string) => void }) {
  return (
    <label
      title={label}
      className="relative inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-foreground/80 hover:bg-accent focus-within:ring-2 focus-within:ring-orange-700/60"
    >
      {icon}
      <span className="absolute bottom-1 start-1.5 end-1.5 h-1 rounded-full" style={{ background: value ?? "transparent" }} />
      <input
        type="color"
        aria-label={label}
        className="absolute inset-0 cursor-pointer opacity-0"
        value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
        onChange={(e) => onPick(e.target.value)}
      />
    </label>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-6 w-px bg-border" />;

/** The formatting toolbar: what's active follows the selection. */
const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export function RichToolbar({ editor, contractId }: { editor: Editor; contractId: string }) {
  const pictureInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const insertPicture = async (file: File | undefined) => {
    if (!file) return;
    if (!PICTURE_TYPES.includes(file.type)) return toast.error("Choose a PNG, JPEG, GIF or WebP picture");
    if (file.size > 10 * 1024 * 1024) return toast.error("The picture is too large (max 10 MB)");
    setUploading(true);
    try {
      const { src } = await contractActions.uploadImage(contractId, file);
      const size = await new Promise<{ width: number; height: number } | null>((resolve) => {
        const img = new window.Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => resolve(null);
        img.src = URL.createObjectURL(file);
      });
      // At most 320px wide at first: a photo of a stamp shouldn't fill the page. Resize it in place after.
      const scale = size ? Math.min(1, 320 / size.width) : 1;
      editor.chain().focus().setImage({
        src, alt: file.name,
        ...(size ? { width: Math.round(size.width * scale), height: Math.round(size.height * scale) } : {}),
      }).run();
    } catch (error) {
      toast.error(extractErrorMessage(error));
    } finally {
      setUploading(false);
    }
  };
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const style = e.getAttributes("textStyle");
      return {
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        block: e.isActive("heading", { level: 1 }) ? "h1" : e.isActive("heading", { level: 2 }) ? "h2"
          : e.isActive("heading", { level: 3 }) ? "h3" : "paragraph",
        font: (style.fontFamily as string | undefined)?.replace(/["']/g, ""),
        size: style.fontSize as string | undefined,
        color: style.color as string | undefined,
        highlight: style.backgroundColor as string | undefined,
        align: (["center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        inTable: e.isActive("table"),
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
      };
    },
  });
  const chain = () => editor.chain().focus();
  // An imported document may use a font or size that isn't in the lists: show it too.
  const fonts = s.font && !FONTS.includes(s.font) ? [s.font, ...FONTS] : FONTS;
  const sizes = s.size && !SIZES.includes(s.size) ? [s.size, ...SIZES] : SIZES;

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      <ToolButton label="Undo" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
        <ArrowUUpLeftIcon className="rtl:-scale-x-100 size-4" />
      </ToolButton>
      <ToolButton label="Redo" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
        <ArrowUUpRightIcon className="rtl:-scale-x-100 size-4" />
      </ToolButton>
      <Divider />
      <Select
        aria-label="Block type"
        size="sm"
        selectedKey={s.block}
        onSelectionChange={(key) => {
          const id = String(key);
          if (id === "paragraph") chain().setParagraph().run();
          else chain().setHeading({ level: Number(id[1]) as 1 | 2 | 3 }).run();
        }}
        triggerClassName="min-w-[7.5rem]"
      >
        {BLOCKS.map((b) => <SelectItem key={b.id} id={b.id}>{b.label}</SelectItem>)}
      </Select>
      <Select
        aria-label="Font"
        size="sm"
        selectedKey={s.font ?? DEFAULT}
        onSelectionChange={(key) => {
          const font = String(key);
          if (font === DEFAULT) chain().unsetFontFamily().run();
          else chain().setFontFamily(font).run();
        }}
        triggerClassName="min-w-[8.5rem]"
      >
        {[DEFAULT, ...fonts].map((f) => (
          <SelectItem key={f} id={f} textValue={f === DEFAULT ? "Default font" : f}>
            <span style={f === DEFAULT ? undefined : { fontFamily: f }}>{f === DEFAULT ? "Default font" : f}</span>
          </SelectItem>
        ))}
      </Select>
      <Select
        aria-label="Font size"
        size="sm"
        selectedKey={s.size ?? DEFAULT}
        onSelectionChange={(key) => {
          const size = String(key);
          if (size === DEFAULT) chain().unsetFontSize().run();
          else chain().setFontSize(size).run();
        }}
        triggerClassName="min-w-[5rem]"
      >
        {[DEFAULT, ...sizes].map((z) => (
          <SelectItem key={z} id={z} textValue={z === DEFAULT ? "Default size" : z}>
            {z === DEFAULT ? "Size" : z.replace("pt", "")}
          </SelectItem>
        ))}
      </Select>
      <Divider />
      <ToolButton label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()}>
        <TextBIcon className="size-4" />
      </ToolButton>
      <ToolButton label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()}>
        <TextItalicIcon className="size-4" />
      </ToolButton>
      <ToolButton label="Underline" active={s.underline} onClick={() => chain().toggleUnderline().run()}>
        <TextUnderlineIcon className="size-4" />
      </ToolButton>
      <ToolButton label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}>
        <TextStrikethroughIcon className="size-4" />
      </ToolButton>
      <ColorButton label="Text colour" value={s.color} icon={<TextAUnderlineIcon className="size-4" />}
        onPick={(c) => chain().setColor(c).run()} />
      <ColorButton label="Highlight" value={s.highlight} icon={<HighlighterIcon className="size-4" />}
        onPick={(c) => chain().setBackgroundColor(c).run()} />
      <ToolButton label="Clear formatting" onClick={() => chain().unsetAllMarks().run()}>
        <EraserIcon className="size-4" />
      </ToolButton>
      <Divider />
      {([
        ["left", "Align left", TextAlignLeftIcon],
        ["center", "Center", TextAlignCenterIcon],
        ["right", "Align right", TextAlignRightIcon],
        ["justify", "Justify", TextAlignJustifyIcon],
      ] as const).map(([align, label, Icon]) => (
        <ToolButton key={align} label={label} active={s.align === align}
          onClick={() => chain().setTextAlign(align).run()}>
          <Icon className="size-4" />
        </ToolButton>
      ))}
      <Divider />
      <ToolButton label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
        <ListBulletsIcon className="size-4" />
      </ToolButton>
      <ToolButton label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListNumbersIcon className="size-4" />
      </ToolButton>
      <ToolButton label="Insert picture" disabled={uploading} onClick={() => pictureInput.current?.click()}>
        <ImageSquareIcon className="size-4" />
      </ToolButton>
      <input
        ref={pictureInput}
        type="file"
        accept={PICTURE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          void insertPicture(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <ToolButton label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <TableIcon className="size-4" />
      </ToolButton>
      {s.inTable && (
        <>
          <ToolButton label="Add row below" onClick={() => chain().addRowAfter().run()}>
            <RowsPlusBottomIcon className="size-4" />
          </ToolButton>
          <ToolButton label="Add column right" onClick={() => chain().addColumnAfter().run()}>
            <ColumnsPlusRightIcon className="size-4" />
          </ToolButton>
          <ToolButton label="Delete table" onClick={() => chain().deleteTable().run()}>
            <TrashIcon className="size-4" />
          </ToolButton>
        </>
      )}
    </div>
  );
}
