import { ArrowDownRightIcon } from "@phosphor-icons/react";
import type { KeyField } from "@/actions/contracts";
import { cn } from "@/lib/utils";

/**
 * The document's key facts for its type (employer, salary, term…), read before the compliance check, shown one
 * after the other as the analysis lands. Each one leads to the clause it was read from.
 */
export function KeyFacts({ fields, onShowFact }: { fields: KeyField[]; onShowFact?: (field: KeyField) => void }) {
  if (!fields.length) return null;
  return (
    <section aria-label="Key facts" className="mt-4">
      <h4 className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Key facts</h4>
      {/* Keyed by the facts: a new analysis plays the reveal again. */}
      <ul key={fields.map((f) => `${f.key}:${f.value}`).join("|")} className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((field, i) => {
          const clickable = !!onShowFact && (field.start !== null || !!field.clause_id);
          const body = (
            <>
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                {field.label}
                {field.found && (
                  <span title="The AI found this kind of fact in this document: it is now looked for in others of this type" className="rounded bg-violet-100 px-1 text-[9px] font-semibold tracking-wide text-violet-800 uppercase">
                    new
                  </span>
                )}
              </span>
              <span className="text-sm font-semibold text-slate-900" dir="auto">{field.value}</span>
              {clickable && (
                <ArrowDownRightIcon aria-hidden className="absolute top-2.5 right-2.5 size-3.5 text-orange-700 opacity-0 transition group-hover:opacity-100" />
              )}
            </>
          );
          const card = cn(
            "group relative flex w-full flex-col gap-0.5 rounded-lg border border-orange-200 bg-orange-50/60 px-3 py-2 text-left",
            // One after the other: each fades and rises in after the one before (not when motion is reduced).
            "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both",
          );
          return (
            <li key={field.key}>
              {clickable ? (
                <button
                  type="button"
                  title={field.excerpt ? `“${field.excerpt}”` : undefined}
                  onClick={() => onShowFact!(field)}
                  className={cn(card, "transition hover:border-orange-400 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-700/60")}
                  style={{ animationDelay: `${i * 140}ms` }}
                >
                  {body}
                </button>
              ) : (
                <div className={card} style={{ animationDelay: `${i * 140}ms` }} title={field.excerpt ? `“${field.excerpt}”` : undefined}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
