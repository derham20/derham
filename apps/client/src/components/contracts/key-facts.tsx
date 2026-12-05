import { ArrowDownRightIcon } from "@phosphor-icons/react";
import type { KeyField } from "@/actions/contracts";
import { cn } from "@/lib/utils";

/**
 * The document's key facts for its type (employer, salary, term…), read before the compliance check, shown one
 * after the other as the analysis lands (the contract page's first side tab). Each one leads to its words in the
 * document.
 */
export function KeyFacts({ fields, onShowFact }: { fields: KeyField[]; onShowFact?: (field: KeyField) => void }) {
  if (!fields.length) return null;
  return (
    <section aria-label="Key facts">
      {/* Keyed by the facts: a new analysis plays the reveal again. */}
      <ul key={fields.map((f) => `${f.key}:${f.value}`).join("|")} className="flex flex-col gap-2">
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
              <span className="text-sm font-semibold text-pretty text-slate-900" dir="auto">{field.value}</span>
              {clickable && (
                <ArrowDownRightIcon aria-hidden className="rtl:-scale-x-100 absolute top-2.5 end-2.5 size-3.5 text-orange-700 opacity-0 transition group-hover:opacity-100" />
              )}
            </>
          );
          const card = cn(
            "group relative flex w-full flex-col gap-0.5 rounded-xl border border-orange-200 bg-card px-3.5 py-2.5 pe-8 text-start shadow-island",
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
