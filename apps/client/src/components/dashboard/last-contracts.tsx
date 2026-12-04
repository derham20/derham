import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, CaretRightIcon } from "@phosphor-icons/react";
import { format, formatDistanceToNow } from "date-fns";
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
import { getStatusLabel } from "@/lib/contract-status";
import type { AttentionTab } from "./kpi-row";

const PAGE_SIZE = 8;

const TABS: { id: AttentionTab; label: string; empty: string }[] = [
  { id: "all", label: "All", empty: "No contracts yet." },
  {
    id: "attention",
    label: "Needs attention",
    empty: "Nothing needs attention. Open contracts with critical or high findings show up here.",
  },
  {
    id: "review",
    label: "Awaiting review",
    empty: "No contract is waiting for a review decision.",
  },
  {
    id: "processing",
    label: "Processing issues",
    empty: "Every analysis finished. Failed or out-of-date analyses show up here.",
  },
];

const SEVERITY_CHIP: Record<Severity, { color: ChipColor; label: string }> = {
  [Severity.CRITICAL]: { color: "rose", label: "Critical" },
  [Severity.HIGH]: { color: "orange", label: "High" },
  [Severity.MEDIUM]: { color: "yellow", label: "Medium" },
  [Severity.LOW]: { color: "gray", label: "Low" },
  [Severity.INFO]: { color: "gray", label: "Info" },
};

const STATUS_CHIP: Record<ContractStatus, ChipColor> = {
  [ContractStatus.DRAFT]: "gray",
  [ContractStatus.UNDER_REVIEW]: "blue",
  [ContractStatus.APPROVED]: "lime",
  [ContractStatus.SIGNED]: "lime",
  [ContractStatus.REJECTED]: "rose",
  [ContractStatus.PROCESSING_FAILED]: "orange",
};

/** The one signal that explains why a row matters: a pipeline problem, else the worst finding. */
function Signal({ contract }: { contract: ContractDocument }) {
  if (hasProcessingIssue(contract)) {
    const stale = [contract.extraction?.status, contract.compliance?.status].includes("stale");
    return (
      <Chip variant="caption" color="orange">
        {stale ? "Out of date" : "Analysis failed"}
      </Chip>
    );
  }
  if (contract.compliance?.status !== "done") {
    const running = [contract.extraction?.status, contract.compliance?.status].includes("running");
    return <span className="text-sm text-muted-foreground">{running ? "Analysing…" : "Not analysed"}</span>;
  }
  const worst = worstSeverity(contract);
  if (!worst) {
    return (
      <Chip variant="caption" color="lime">
        No findings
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
        <TableColumn isRowHeader>Contract</TableColumn>
        <TableColumn>Signal</TableColumn>
        <TableColumn className="hidden sm:table-cell">Score</TableColumn>
        <TableColumn className="hidden md:table-cell">Status</TableColumn>
        <TableColumn className="hidden lg:table-cell">Updated</TableColumn>
        <TableColumn className="w-8">
          <span className="sr-only">Open</span>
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
            className="cursor-pointer hover:bg-muted/40"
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
              {typeof c.compliance_score === "number" ? Math.round(c.compliance_score) : "–"}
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
              <CaretRightIcon aria-hidden className="size-4 text-muted-foreground" />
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
          Last contracts
          <span className="ml-2 text-sm font-normal text-muted-foreground">{insights.total} total</span>
        </h2>
        <Link
          to="/contracts"
          className="flex items-center gap-1 text-sm font-medium text-orange-700 hover:underline"
        >
          All contracts
          <ArrowRightIcon aria-hidden className="size-3.5" />
        </Link>
      </div>
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => onTabChange(key as AttentionTab)}
      >
        <div className="overflow-x-auto">
          <TabList aria-label="Filter contracts">
            {TABS.map((t) => (
              <Tab key={t.id} id={t.id} count={rowsFor[t.id].length}>
                {t.label}
              </Tab>
            ))}
          </TabList>
        </div>
        {TABS.map((t) => (
          <TabPanel key={t.id} id={t.id} className="mt-3">
            <ContractsTable
              rows={rowsFor[t.id].slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)}
              label={t.label}
              empty={t.empty}
            />
          </TabPanel>
        ))}
      </Tabs>
      <Pagination page={current} totalPages={totalPages} onChange={setPage} aria-label="Contracts pages" />
    </section>
  );
}
