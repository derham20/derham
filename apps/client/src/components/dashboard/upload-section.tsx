import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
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
    title: "Upload a document",
    description: "PDF, DOCX, TXT or a photo. AI reads it for you.",
    icon: FileArrowUpIcon,
    pick: {
      mode: "upload",
      accept: ".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp,.heic",
    },
  },
  {
    title: "Scan a paper copy",
    description: "Photograph each page. We assemble and read it.",
    icon: ScanIcon,
    pick: { mode: "scan", accept: "image/*" },
  },
  {
    title: "Write from scratch",
    description: "Draft clause by clause, with templates and AI help.",
    icon: NotePencilIcon,
    to: "/contracts/create/write",
  },
];

// Upload is the main way in, so it carries the brand colour; the other two are islands.
// Dark ink on orange, never white (DESIGN.md "orange rule": 9.05:1 vs 2.11:1).
const cardBase =
  "group relative flex min-h-36 flex-col justify-between gap-6 rounded-2xl border p-5 text-left transition-[background-color,border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0";
const cardTone = {
  primary: "border-primary bg-primary text-foreground shadow-island hover:bg-primary/90",
  default: "bg-card shadow-island hover:border-primary/40",
};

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

export function UploadSection({
  title = "Start a new contract",
  description = "Upload, scan or write it. Derham splits it into clauses and checks it against your policies.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <section aria-labelledby="new-contract-title" className="space-y-3">
      <div>
        <h2 id="new-contract-title" className="text-lg font-semibold font-title">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {actions.map((action, index) => {
          const primary = index === 0;
          const className = cn(cardBase, cardTone[primary ? "primary" : "default"]);
          const content = (
            <>
              <div className="flex items-start justify-between">
                <span
                  className={cn(
                    "flex size-11 items-center justify-center rounded-xl transition-colors",
                    primary
                      ? "bg-black/10 text-foreground"
                      : "bg-primary/10 text-orange-700 group-hover:bg-primary group-hover:text-foreground",
                  )}
                >
                  <action.icon className="size-6" weight="duotone" />
                </span>
                <ArrowRightIcon
                  aria-hidden
                  className={cn(
                    "size-5 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none",
                    primary ? "text-foreground" : "text-muted-foreground group-hover:text-orange-700",
                  )}
                />
              </div>
              <div>
                <div className="text-base font-semibold">{action.title}</div>
                <p className={cn("mt-0.5 text-sm", primary ? "text-foreground/80" : "text-muted-foreground")}>
                  {action.description}
                </p>
              </div>
            </>
          );
          return action.pick ? (
            <FilePickAction key={action.title} {...action.pick} className={className}>
              {content}
            </FilePickAction>
          ) : (
            <Link key={action.title} to={action.to} className={className}>
              {content}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

const BUTTONS: { label: string; action: UploadAction; primary?: boolean }[] = [
  { label: "Scan", action: actions[1] },
  { label: "Create", action: actions[2] },
  { label: "Import", action: actions[0], primary: true },
];

/** The three key actions as header buttons (BoardUI template style); Import leads. */
export function QuickActions({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {BUTTONS.map(({ label, action, primary }) => {
        const cls = cn(
          "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          primary
            ? "bg-primary text-foreground shadow-island hover:bg-primary/90"
            : "border bg-card shadow-island hover:border-primary/40",
        );
        const content = (
          <>
            <action.icon aria-hidden className={cn("size-4", !primary && "text-orange-700")} weight="bold" />
            {label}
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
