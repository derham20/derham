import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, CaretRightIcon } from "@phosphor-icons/react";
import { format, formatDistanceToNow } from "@/lib/dates";
import { Tabs, TabList, Tab, TabPanel } from "@/components/base/tabs/tabs";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/base/table/table";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Pagination } from "@/components/base/pagination/pagination";
import { ContractStatus, Severity, type ContractDocument } from "@/actions/contracts";
import {
  hasProcessingIssue,
  worstSeverity,
  type DashboardInsights,
} from "@/actions/hooks/use-dashboard-insights";
import { getStatusLabel, STATUS_CHIP } from "@/lib/contract-status";
import type { AttentionTab } from "./kpi-row";
import { t } from "@/i18n";
import { SEVERITY_LABEL } from "@/lib/severity";

const PAGE_SIZE = 8;

// Labels and empty states are translation keys, read at render.
const TABS = [
  { id: "all", label: "dashboard.tabs.all", empty: "dashboard.tabs.allEmpty" },
  { id: "attention", label: "dashboard.kpi.attention", empty: "dashboard.tabs.attentionEmpty" },
  { id: "review", label: "dashboard.kpi.review", empty: "dashboard.tabs.reviewEmpty" },
  { id: "processing", label: "dashboard.kpi.processing", empty: "dashboard.tabs.processingEmpty" },
] as const satisfies readonly { id: AttentionTab; label: string; empty: string }[];

const SEVERITY_CHIP: Record<Severity, { color: ChipColor; label: string }> = {
  [Severity.CRITICAL]: { color: "rose", get label() { return SEVERITY_LABEL[Severity.CRITICAL]; } },
  [Severity.HIGH]: { color: "orange", get label() { return SEVERITY_LABEL[Severity.HIGH]; } },
  [Severity.MEDIUM]: { color: "yellow", get label() { return SEVERITY_LABEL[Severity.MEDIUM]; } },
  [Severity.LOW]: { color: "gray", get label() { return SEVERITY_LABEL[Severity.LOW]; } },
  [Severity.INFO]: { color: "gray", get label() { return SEVERITY_LABEL[Severity.INFO]; } },
};


/** The one signal that explains why a row matters: a pipeline problem, else the worst finding. */
function Signal({ contract }: { contract: ContractDocument }) {
  if (hasProcessingIssue(contract)) {
    const stale = [contract.extraction?.status, contract.compliance?.status].includes("stale");
    return (
      <Chip variant="caption" color="orange">
        {stale ? t("dashboard.signal.stale") : t("dashboard.signal.failed")}
      </Chip>
    );
  }
  if (contract.compliance?.status !== "done") {
    const running = [contract.extraction?.status, contract.compliance?.status].includes("running");
    return <span className="text-sm text-muted-foreground">{running ? t("dashboard.signal.running") : t("dashboard.signal.notAnalysed")}</span>;
  }
  const worst = worstSeverity(contract);
  if (!worst) {
    return (
      <Chip variant="caption" color="lime">
        {t("dashboard.signal.noFindings")}
      </Chip>
    );
  }
  const { color, label } = SEVERITY_CHIP[worst];
  return (
    <Chip variant="caption" color={color}>
      {label}
    </Chip>
  );
}

function ContractsTable({ rows, label, empty }: { rows: ContractDocument[]; label: string; empty: string }) {
  const navigate = useNavigate();
  return (
    <Table aria-label={label} size="sm">
      <TableHeader>
        <TableColumn isRowHeader>{t("dashboard.table.contract")}</TableColumn>
        <TableColumn>{t("dashboard.table.signal")}</TableColumn>
        <TableColumn className="hidden sm:table-cell">{t("dashboard.table.score")}</TableColumn>
        <TableColumn className="hidden md:table-cell">{t("dashboard.table.status")}</TableColumn>
        <TableColumn className="hidden lg:table-cell">{t("dashboard.table.updated")}</TableColumn>
        <TableColumn className="w-8">
          <span className="sr-only">{t("notifications.open")}</span>
        </TableColumn>
      </TableHeader>
      <TableBody
        items={rows}
        renderEmptyState={() => (
          <p className="px-3 py-10 text-center text-sm text-muted-foreground">{empty}</p>
        )}
      >
        {(c) => (
          <TableRow
            id={c._id}
            onAction={() => navigate({ to: "/contracts/$id", params: { id: c._id } })}
          >
            <TableCell>
              <div className="min-w-0 max-w-[16rem] sm:max-w-xs">
                <p className="truncate font-medium">{c.file_name}</p>
                <p className="text-xs text-muted-foreground">
                  {format(new Date(c.created_at), "MMM d, yyyy")}
                </p>
              </div>
            </TableCell>
            <TableCell>
              <Signal contract={c} />
            </TableCell>
            <TableCell className="hidden tabular-nums sm:table-cell">
              {typeof c.compliance_score === "number" ? (
                Math.round(c.compliance_score)
              ) : (
                // Say why there's no score, so it doesn't read as lost data.
                <span className="text-xs text-muted-foreground">
                  {c.status === ContractStatus.PROCESSING_FAILED ? t("dashboard.signal.stopped") : t("dashboard.signal.notScored")}
                </span>
              )}
            </TableCell>
            <TableCell className="hidden md:table-cell">
              <Chip variant="caption" color={STATUS_CHIP[c.status] ?? "gray"}>
                {getStatusLabel(c.status)}
              </Chip>
            </TableCell>
            <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
              {formatDistanceToNow(new Date(c.last_updated), { addSuffix: true })}
            </TableCell>
            <TableCell>
              <CaretRightIcon aria-hidden className="rtl:-scale-x-100 size-4 text-muted-foreground" />
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

export function LastContracts({
  insights,
  tab,
  onTabChange,
}: {
  insights: DashboardInsights;
  tab: AttentionTab;
  onTabChange: (tab: AttentionTab) => void;
}) {
  const [page, setPage] = useState(1);
  // Back to page 1 whenever the filter changes, from a tab or a KPI click.
  const [pageTab, setPageTab] = useState(tab);
  if (pageTab !== tab) {
    setPageTab(tab);
    setPage(1);
  }
  const rowsFor: Record<AttentionTab, ContractDocument[]> = {
    all: insights.all,
    attention: insights.needsAttention,
    review: insights.awaitingReview,
    processing: insights.processingIssues,
  };
  const rows = rowsFor[tab];
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);

  return (
    <section
      id="dashboard-worklist"
      aria-labelledby="last-contracts-title"
      className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4 shadow-island sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="last-contracts-title" className="font-title text-base font-semibold">
          {t("dashboard.last.title")}
          <span className="ms-2 text-sm font-normal text-muted-foreground">{t("dashboard.last.total", { count: insights.total })}</span>
        </h2>
        <Link
          to="/contracts"
          className="flex items-center gap-1 text-sm font-medium text-orange-700 hover:underline"
        >
          {t("dashboard.last.all")}
          <ArrowRightIcon aria-hidden className="rtl:-scale-x-100 size-3.5" />
        </Link>
      </div>
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => onTabChange(key as AttentionTab)}
      >
        <div className="overflow-x-auto">
          <TabList aria-label={t("dashboard.last.filter")}>
            {TABS.map((tab) => (
              <Tab key={tab.id} id={tab.id} count={rowsFor[tab.id].length}>
                {t(tab.label)}
              </Tab>
            ))}
          </TabList>
        </div>
        {TABS.map((tab) => (
          <TabPanel key={tab.id} id={tab.id} className="mt-3">
            <ContractsTable
              rows={rowsFor[tab.id].slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)}
              label={t(tab.label)}
              empty={t(tab.empty)}
            />
          </TabPanel>
        ))}
      </Tabs>
      <Pagination page={current} totalPages={totalPages} onChange={setPage} aria-label={t("dashboard.last.pages")} />
    </section>
  );
}
