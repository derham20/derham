import { useEffect, useRef, useState } from "react";
import { DownloadSimpleIcon, FileTextIcon, InfoIcon } from "@phosphor-icons/react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";
// Bundled by Vite as a .js worker: the client's nginx doesn't serve .mjs as JavaScript.
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";
import type { ContractDocument } from "@/actions/contracts";
import { useLatestFile, useOriginalFile } from "@/actions/hooks/use-contracts";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { Button } from "@/components/ui/button";
import { MarkdownPreview } from "@/components/editor/markdown-preview";
import { cx } from "@/utils/cx";

// The contract as it really is: the uploaded original, page by page, in a
// scrollable viewer. Contracts written in the app (or while the original
// can't be fetched) show their text laid out as a page instead, and say so.

type Kind = "pdf" | "image" | "other";

function kindOf(file: Blob, fileName: string): Kind {
  const type = file.type.toLowerCase();
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (type === "application/pdf" || ext === "pdf") return "pdf";
  if (type.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return "image";
  return "other";
}

interface OriginalFilePreviewProps {
  contractId: string;
  contract: ContractDocument;
  /** Viewer height cap; the pages scroll inside it. */
  className?: string;
}

export function OriginalFilePreview({ contractId, contract, className }: OriginalFilePreviewProps) {
  const { data: file } = useOriginalFile(contractId);
  const fileName = contract.file_name || "contract";

  return (
    <section aria-label="Contract preview" className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-island">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-sm font-medium" dir="auto">
            {fileName}
          </span>
        </div>
        {file && (
          <Button variant="outline" size="sm" onClick={() => downloadOriginal(file, fileName)}>
            <DownloadSimpleIcon aria-hidden className="size-4" />
            Download original
          </Button>
        )}
      </header>

      <div className={cx("overflow-y-auto bg-muted/60 p-3 sm:p-6", className)}>
        <OriginalFilePages contractId={contractId} contract={contract} />
      </div>
    </section>
  );
}

/**
 * Just the pages (no frame). Once the contract has been edited, its latest version by default (the upload with every
 * saved edit, as a PDF), with the upload one click away; else the upload, or its text when it can't be shown.
 */
export function OriginalFilePages({ contractId, contract }: { contractId: string; contract: ContractDocument }) {
  const { data: file, isLoading, isError } = useOriginalFile(contractId);
  const fileName = contract.file_name || "contract";
  const hasUpload = !!file || isLoading;
  const [chosen, setChosen] = useState<"latest" | "original" | null>(null);
  const source = chosen ?? (contract.version > 1 || (!isLoading && !file) ? "latest" : "original");
  const latest = useLatestFile(contractId, contract.version, source === "latest");

  const picker = hasUpload && contract.version > 1 && (
    <div className="mx-auto mb-3 flex w-full max-w-[816px] flex-wrap items-center justify-between gap-2">
      <SegmentedControl
        aria-label="Which file"
        selectedKeys={[source]}
        onSelectionChange={(keys) => {
          const next = [...keys][0];
          if (next === "latest" || next === "original") setChosen(next);
        }}
      >
        <SegmentedControlItem id="latest">Latest version (v{contract.version})</SegmentedControlItem>
        <SegmentedControlItem id="original">Original upload</SegmentedControlItem>
      </SegmentedControl>
      {source === "latest" && latest.data && (
        <Button variant="outline" size="sm" onClick={() => downloadOriginal(latest.data, `${fileName.replace(/\.(pdf|docx|txt|md)$/i, "")} (v${contract.version}).pdf`)}>
          <DownloadSimpleIcon aria-hidden className="size-4" />
          Download v{contract.version}
        </Button>
      )}
    </div>
  );

  if (source === "latest") {
    if (latest.isLoading) return <>{picker}<Skeleton className="mx-auto aspect-[1/1.414] w-full max-w-[816px] rounded-sm" /></>;
    if (latest.data) return <>{picker}<PdfPages file={latest.data} /></>;
    // Couldn't be made (e.g. the server can't print PDFs): the saved text instead.
    return <>{picker}<TextPage content={contract.content} note="The latest version can't be shown as a file right now, so this is its text." /></>;
  }
  const kind = file ? kindOf(file, fileName) : null;
  if (isLoading) return <Skeleton className="mx-auto aspect-[1/1.414] w-full max-w-[816px] rounded-sm" />;
  if (kind === "pdf" && file) return <>{picker}<PdfPages file={file} /></>;
  if (kind === "image" && file) return <>{picker}<ImagePage file={file} alt={fileName} /></>;
  return (
    <>{picker}<TextPage
      content={contract.content}
      note={
        kind === "other"
          ? "This file type can't be shown in the browser. Below is the text read from it; download the original to see the layout."
          : isError
            ? "The original file isn't available yet, so this is the text read from it."
            : undefined
      }
    /></>
  );
}

/** Saves the uploaded original under its own name. */
export function downloadOriginal(file: Blob, fileName: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** The OCR'd / written text laid out as a page. */
export function TextPage({ content, note }: { content?: string; note?: string }) {
  return (
    <div className="mx-auto flex w-full max-w-[816px] flex-col gap-3">
      {note && (
        <p className="flex items-start gap-2 rounded-lg bg-card px-3 py-2 text-sm text-muted-foreground">
          <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {note}
        </p>
      )}
      <article className="paper min-h-[600px] rounded-sm bg-white px-[8%] py-[9%] shadow-md" dir="auto">
        {content?.trim() ? (
          <MarkdownPreview content={content} />
        ) : (
          <p className="text-center text-sm text-muted-foreground">This contract has no text yet.</p>
        )}
      </article>
    </div>
  );
}

function ImagePage({ file, alt }: { file: Blob; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  // Object URL lifetime follows the blob (an external resource to release).
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return null;
  return <img src={url} alt={alt} className="paper mx-auto w-full max-w-[816px] rounded-sm bg-white shadow-md" />;
}

function PdfPages({ file }: { file: Blob }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);

  // Load the PDF once per file; pdf.js owns a worker, destroyed on cleanup.
  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | null = null;
    (async () => {
      // One shared worker, started the first time a PDF is shown.
      if (!GlobalWorkerOptions.workerPort) GlobalWorkerOptions.workerPort = new PdfWorker();
      const data = new Uint8Array(await file.arrayBuffer());
      task = getDocument({ data });
      const loaded = await task.promise;
      if (!cancelled) setDoc(loaded);
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [file]);

  if (failed) return <p className="py-12 text-center text-sm text-destructive">This PDF couldn't be opened.</p>;
  if (!doc) return <Skeleton className="mx-auto aspect-[1/1.414] w-full max-w-[816px] rounded-sm" />;

  return (
    <div className="mx-auto flex w-full max-w-[816px] flex-col gap-4">
      {Array.from({ length: doc.numPages }, (_, i) => (
        <PdfPage key={i} doc={doc} pageNumber={i + 1} total={doc.numPages} />
      ))}
    </div>
  );
}

function PdfPage({ doc, pageNumber, total }: { doc: PDFDocumentProxy; pageNumber: number; total: number }) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(pageNumber <= 2);
  const [rendered, setRendered] = useState(false);

  // Render a page only when it nears the viewport: long contracts stay fast.
  useEffect(() => {
    if (visible || !holderRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setVisible(true),
      { rootMargin: "800px 0px" }
    );
    observer.observe(holderRef.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !canvasRef.current || !holderRef.current) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    (async () => {
      const page = await doc.getPage(pageNumber);
      const canvas = canvasRef.current;
      const holder = holderRef.current;
      if (cancelled || !canvas || !holder) return;
      const base = page.getViewport({ scale: 1 });
      const cssWidth = holder.clientWidth || 816;
      const scale = (cssWidth / base.width) * Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      renderTask = page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport });
      await renderTask.promise;
      if (!cancelled) setRendered(true);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [visible, doc, pageNumber]);

  return (
    <figure ref={holderRef} className="flex flex-col gap-1.5">
      <div className="paper relative w-full overflow-hidden rounded-sm bg-white shadow-md">
        {!rendered && <div aria-hidden className="aspect-[1/1.414] w-full" />}
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Page ${pageNumber} of ${total}`}
          className={cx("block h-auto w-full", !rendered && "absolute inset-0 opacity-0")}
        />
      </div>
      <figcaption className="text-center text-xs text-muted-foreground tabular-nums">
        Page {pageNumber} of {total}
      </figcaption>
    </figure>
  );
}
