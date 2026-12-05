import { useState } from "react";
import { CaretDownIcon, CheckCircleIcon, MinusCircleIcon, ScalesIcon, XCircleIcon } from "@phosphor-icons/react";
import type { RuleCheck } from "@/actions/contracts";
import { cn } from "@/lib/utils";

const STATUS = {
  compliant: { icon: CheckCircleIcon, label: "Complies", tone: "text-green-700", row: "" },
  partial: { icon: MinusCircleIcon, label: "Partly complies", tone: "text-amber-700", row: "bg-amber-50/70" },
  non_compliant: { icon: XCircleIcon, label: "Doesn't comply", tone: "text-red-700", row: "bg-red-50/70" },
  missing: { icon: XCircleIcon, label: "Missing", tone: "text-red-700", row: "bg-red-50/70" },
} as const;

/**
 * Under a clause: every law or policy rule it was checked against, and whether it complies, with why and the
 * article it rests on. Problems come first and open by default; a clause that complies with everything stays folded.
 */
export function ClauseChecks({ checks }: { checks: RuleCheck[] }) {
  const problems = checks.filter((c) => c.status !== "compliant");
  const [open, setOpen] = useState(problems.length > 0);
  if (!checks.length) return null;
  const sorted = [...problems, ...checks.filter((c) => c.status === "compliant")];

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-white/60">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-start text-xs text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-700/60"
      >
        <ScalesIcon aria-hidden className="size-4 text-slate-500" />
        <span>
          Checked against {checks.length} rule{checks.length === 1 ? "" : "s"}:{" "}
          {problems.length === 0 ? (
            <span className="font-semibold text-green-700">complies with all</span>
          ) : (
            <span className="font-semibold text-red-700">
              {problems.length} issue{problems.length === 1 ? "" : "s"}
            </span>
          )}
        </span>
        <CaretDownIcon aria-hidden className={cn("ms-auto size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {sorted.map((check) => {
            const s = STATUS[check.status] ?? STATUS.partial;
            const Icon = s.icon;
            return (
              <li key={check.rule_key || check.title} className={cn("flex gap-2 px-3 py-2 text-xs", s.row)}>
                <Icon aria-label={s.label} weight="fill" className={cn("mt-0.5 size-4 shrink-0", s.tone)} />
                <div className="min-w-0 flex-1">
                  <p className="text-slate-800">
                    <span className="font-semibold">{check.title}</span>
                    <span className="text-slate-500"> · {check.policy_name}</span>
                  </p>
                  {check.status !== "compliant" && check.reason && <p className="mt-0.5 text-slate-600">{check.reason}</p>}
                  {check.legal_basis.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {check.legal_basis.map((b, i) => (
                        <span key={i}>
                          {i > 0 && "; "}
                          {b.source_url ? (
                            <a href={b.source_url} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-orange-700">
                              {b.citation}
                            </a>
                          ) : (
                            b.citation
                          )}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
