import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, type ReactNode } from "react";
import { setPendingUpload, type PendingUpload } from "@/stores/pending-upload";
import { ArrowRightIcon, FileArrowUpIcon, NotePencilIcon, ScanIcon, type Icon as PhosphorIcon } from "@phosphor-icons/react";

interface UploadAction {
  title: string;
  description: string;
  icon: PhosphorIcon;
  /** Opens the file explorer directly instead of navigating. */
  pick?: { mode: PendingUpload["mode"]; accept: string };
  to?: string;
}

const actions: UploadAction[] = [
  {
    title: "Upload Document",
    description: "Drop in a PDF, DOCX or TXT file and let AI read it for you.",
    icon: FileArrowUpIcon,
    pick: {
      mode: "upload",
      accept: ".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp,.heic",
    },
  },
  {
    title: "Scan Document",
    description: "Snap a photo of a paper contract — we'll OCR and extract it.",
    icon: ScanIcon,
    pick: { mode: "scan", accept: "image/*" },
  },
  {
    title: "Write From Scratch",
    description: "Start with a blank contract and draft it clause by clause.",
    icon: NotePencilIcon,
    to: "/contracts/create/write",
  },
];

const actionClass =
  "group relative flex-1 flex items-center gap-5 px-6 rounded-xl border bg-muted/20 hover:bg-primary/5 hover:border-primary/40 transition-colors overflow-hidden text-left";

/** Opens the OS file explorer; once files are chosen, hands them to the upload page. */
function FilePickAction({
  mode,
  accept,
  children,
}: {
  mode: PendingUpload["mode"];
  accept: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className={actionClass}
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

export function UploadSection() {
  return (
    <div className="p-6 border rounded-xl shadow-island bg-card h-full flex flex-col">
      <div className="flex items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-xl font-bold font-title mb-1">
            Upload a new contract
          </h1>
          <p className="text-sm text-muted-foreground">
            Get started by uploading, scanning, or writing a new contract.
          </p>
        </div>
        <span className="hidden sm:inline-block shrink-0 text-xs font-medium text-primary bg-primary/10 rounded-full px-3 py-1.5">
          AI-powered analysis
        </span>
      </div>

      <div className="flex-1 flex flex-col gap-4">
        {actions.map((action) => {
          const content = (
            <>
              <div className="size-16 shrink-0 rounded-2xl bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-white transition-colors">
                <action.icon className="size-7" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-base">{action.title}</div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {action.description}
                </p>
              </div>
              <ArrowRightIcon className="size-5 text-muted-foreground shrink-0 group-hover:text-primary group-hover:translate-x-1 transition-all" />
            </>
          );
          return action.pick ? (
            <FilePickAction key={action.title} {...action.pick}>
              {content}
            </FilePickAction>
          ) : (
            <Link key={action.title} to={action.to} className={actionClass}>
              {content}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
