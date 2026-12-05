import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { setPendingUpload, type PendingUpload } from "@/stores/pending-upload";
import { FileArrowUpIcon, NotePencilIcon, ScanIcon, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import { t } from "@/i18n";

interface UploadAction {
  icon: PhosphorIcon;
  /** Opens the file explorer directly instead of navigating. */
  pick?: { mode: PendingUpload["mode"]; accept: string };
  to?: string;
}

const actions: UploadAction[] = [
  {
    icon: FileArrowUpIcon,
    pick: {
      mode: "upload",
      accept: ".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp,.heic",
    },
  },
  {
    icon: ScanIcon,
    pick: { mode: "scan", accept: "image/*" },
  },
  {
    icon: NotePencilIcon,
    to: "/contracts/create/write",
  },
];

/** Opens the OS file explorer; once files are chosen, hands them to the upload page. */
function FilePickAction({
  mode,
  accept,
  className,
  children,
}: {
  mode: PendingUpload["mode"];
  accept: string;
  className: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className={className}
      >
        {children}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={mode === "scan"}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length === 0) return;
          setPendingUpload({ mode, files });
          navigate({
            to: "/contracts/create/upload",
            search: mode === "scan" ? { mode: "scan" } : {},
          });
        }}
      />
    </>
  );
}

const BUTTONS = [
  { label: "dashboard.actions.import", action: actions[0], primary: true },
  { label: "dashboard.actions.create", action: actions[2] },
  { label: "dashboard.actions.scan", action: actions[1] },
] as const satisfies readonly { label: string; action: UploadAction; primary?: boolean }[];

/** The three key actions as header buttons (BoardUI template style); Import leads.
 *  White on orange is the user's call (2026-12-04), though DESIGN.md's "orange
 *  rule" measures it at 2.11:1; the bold weight helps but doesn't reach 4.5:1. */
export function QuickActions({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {BUTTONS.map((button) => {
        const { label, action } = button;
        const primary = "primary" in button && button.primary;
        const cls = cn(
          "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          primary
            ? "bg-primary font-semibold text-white shadow-island hover:bg-primary/90"
            : "border bg-card shadow-island hover:border-primary/40",
        );
        const content = (
          <>
            <action.icon aria-hidden className={cn("size-4", !primary && "text-orange-700")} weight="bold" />
            {t(label)}
          </>
        );
        return action.pick ? (
          <FilePickAction key={label} {...action.pick} className={cls}>
            {content}
          </FilePickAction>
        ) : (
          <Link key={label} to={action.to} className={cls}>
            {content}
          </Link>
        );
      })}
    </div>
  );
}
