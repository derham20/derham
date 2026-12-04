import { Meter } from "@/components/base/meter/meter";
import { Counter } from "@/components/base/badges/counter";
import type { DashboardInsights } from "@/actions/hooks/use-dashboard-insights";

const humanize = (s: string) => {
  const t = s.replace(/_/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-island sm:p-5">
      <h2 className="font-title text-base font-semibold">{title}</h2>
      <p className="mb-4 text-xs text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}

export function RiskInsights({ insights }: { insights: DashboardInsights }) {
  const { topRiskDomains, missingClauses } = insights;
  const max = Math.max(1, ...topRiskDomains.map((d) => d.count));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Panel title="Top risk areas" hint="Findings by domain, across contracts not rejected">
        {topRiskDomains.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No findings yet. They appear once a compliance check has run.
          </p>
        ) : (
          <ul className="space-y-3">
            {topRiskDomains.map((d) => (
              <li key={d.domain}>
                <Meter
                  label={humanize(d.domain)}
                  value={d.count}
                  maxValue={max}
                  valueLabel={`${d.count} finding${d.count === 1 ? "" : "s"}`}
                  size="sm"
                />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Most often missing clauses" hint="Critical clauses the analysis could not find">
        {missingClauses.length === 0 ? (
          <p className="text-sm text-muted-foreground">No missing critical clauses reported.</p>
        ) : (
          <ol className="space-y-2">
            {missingClauses.map((m) => (
              <li key={m.clause} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate">{humanize(m.clause)}</span>
                <Counter aria-label={`Missing in ${m.count} contracts`}>{m.count}</Counter>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
