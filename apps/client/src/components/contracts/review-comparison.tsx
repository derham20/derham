import { useMemo } from "react";
import { GitDiffIcon, XIcon } from "@phosphor-icons/react";
import type { ChangeRow, ContractDocument } from "@/actions/contracts";
import { useContractChanges, useContractVersion } from "@/actions/hooks/use-contracts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { RichDocumentView } from "@/components/editor/rich-document-view";
import type { Highlight } from "@/components/editor/key-fact-highlights";
import { cursorColorFor } from "@/lib/collab-ws";
import { extractErrorMessage } from "@/actions/api";
import { t } from "@/i18n";

/**
 * A line of the document's text (headings "#", list items "- " or "1.", quotes "> ", table rows "| a | b |") as the
 * words shown on the page, to find them in the rendered document. A table row gives one piece per cell.
 */
function pieces(line: string): string[] {
  const text = line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ") // pictures
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*>\s?/, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
    .replace(/\*\*|__|~~/g, "")
    .trim();
  if (!text || /^[-|:\s]+$/.test(text)) return []; // empty, a rule or a table's separator row
  return text.startsWith("|") ? text.split("|").map((c) => c.trim()).filter((c) => c.length > 1) : [text];
}

/** One document's change marks: who changed each line (their colour), in the order the lines come. */
function marks(rows: ChangeRow[], side: "left" | "right", label: (ids: string[], version: number | null) => string): Highlight[] {
  const out: Highlight[] = [];
  rows.forEach((row, i) => {
    const line = row[side];
    if (!line) return;
    const people = side === "left" ? (row.left?.removed_by ?? []) : (row.right?.added_by ?? []);
    const changed = side === "left" ? row.kind === "removed" || row.kind === "changed" : people.length > 0;
    if (!changed) return;
    const version = side === "left" ? (row.left?.removed_in ?? null) : (row.right?.added_in ?? null);
    for (const text of pieces(line.text)) {
      out.push({
        key: `${side}-${i}`,
        label: label(people, version),
        text,
        color: people[0] ? cursorColorFor(people[0]) : "#78716c",
        struck: side === "left",
      });
    }
  });
  return out;
}

/**
 * FR-WF-02, reviewing: the original and the version under review, each as the whole document as it looks, side by
 * side. In the version under review, what each person wrote is marked in their colour (the colour of their live
 * cursor); in the original, what they removed is struck through in theirs. Hovering a mark says who and when.
 */
export function ReviewComparison({ contract, onClose }: { contract: ContractDocument; onClose: () => void }) {
  const changes = useContractChanges(contract._id, contract.version, true);
  const data = changes.data;
  const base = useContractVersion(contract._id, data?.base_version ?? null);

  const names = useMemo(
    () => new Map((data?.authors ?? []).map((a) => [a.id, a.name ?? t("review.compare.former")])),
    [data]
  );
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of data?.rows ?? []) {
      for (const id of new Set([...(r.right?.added_by ?? []), ...(r.left?.removed_by ?? [])])) c.set(id, (c.get(id) ?? 0) + 1);
    }
    return c;
  }, [data]);
  const changed = (data?.rows ?? []).filter((r) => r.kind !== "same").length;

  const { removedMarks, addedMarks } = useMemo(() => {
    const who = (ids: string[]) => ids.map((id) => names.get(id) ?? t("review.compare.former")).join(", ");
    const rows = data?.rows ?? [];
    return {
      removedMarks: marks(rows, "left", (ids, v) =>
        ids.length ? t("review.compare.removedBy", { who: who(ids), version: v }) : t("review.compare.removed")),
      addedMarks: marks(rows, "right", (ids, v) => t("review.compare.addedBy", { who: who(ids), version: v })),
    };
  }, [data, names]);

  const sameVersion = data && data.base_version === data.final_version;

  return (
    <section aria-label={t("review.compare.title")} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-island sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-title text-base font-semibold">
            <GitDiffIcon aria-hidden className="size-5 text-orange-700" />
            {t("review.compare.title")}
          </h2>
          {data && data.base_version !== null && (
            <p className="text-sm text-muted-foreground">
              {t("review.compare.subtitle", { base: data.base_version, final: data.final_version, count: changed })}
            </p>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          <XIcon aria-hidden className="size-4" />
          {t("review.compare.close")}
        </Button>
      </div>

      {data && data.authors.length > 0 && (
        <ul aria-label={t("review.compare.legend")} className="flex flex-wrap gap-2">
          {data.authors.map((a) => {
            const color = cursorColorFor(a.id);
            return (
              <li
                key={a.id}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
                style={{
                  borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
                  backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
                }}
              >
                <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
                <span className="font-medium">{a.name ?? t("review.compare.former")}</span>
                <span className="text-muted-foreground">{t("review.compare.changes", { count: counts.get(a.id) ?? 0 })}</span>
              </li>
            );
          })}
        </ul>
      )}

      {changes.isError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          <span>{extractErrorMessage(changes.error) || t("review.compare.loadError")}</span>
          <Button variant="outline" size="sm" onClick={() => changes.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      )}
      {data && changed === 0 && (
        <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t("review.compare.noChanges")}</p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Pane title={data?.base_version != null ? t("review.compare.original", { version: data.base_version }) : t("review.compare.originalShort")}>
          {changes.isLoading || base.isLoading ? (
            <Skeleton className="h-96 rounded-lg" />
          ) : base.data ? (
            <RichDocumentView doc={base.data.content_doc} contractId={contract._id} highlights={sameVersion ? [] : removedMarks} />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {base.isError ? extractErrorMessage(base.error) : t("review.compare.noOriginal")}
            </p>
          )}
        </Pane>
        <Pane title={t("review.compare.underReview", { version: data?.final_version ?? contract.version })} current>
          {changes.isLoading ? (
            <Skeleton className="h-96 rounded-lg" />
          ) : contract.content_doc ? (
            <RichDocumentView doc={contract.content_doc} contractId={contract._id} highlights={addedMarks} />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">{t("review.compare.noText")}</p>
          )}
        </Pane>
      </div>
    </section>
  );
}

/** One document, on its sheet, scrolling on its own. */
function Pane({ title, current, children }: { title: string; current?: boolean; children: React.ReactNode }) {
  return (
    <div className="paper flex min-w-0 flex-col overflow-hidden rounded-xl border bg-white">
      <p
        className={
          current
            ? "border-b bg-orange-500/10 px-4 py-2 text-xs font-semibold text-orange-700"
            : "border-b bg-muted/60 px-4 py-2 text-xs font-semibold text-muted-foreground"
        }
      >
        {title}
      </p>
      <div className="max-h-[calc(100dvh-15rem)] overflow-y-auto px-5 py-5 sm:px-8">{children}</div>
    </div>
  );
}
