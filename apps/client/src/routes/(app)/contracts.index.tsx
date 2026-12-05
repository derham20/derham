import { useHeader } from "@/stores/header";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/base/select/select";
import { format } from "@/lib/dates";
import { ContractStatus } from "@/actions/contracts";
import { getStatusLabel, isTreated, STATUS_CHIP } from "@/lib/contract-status";
import { Chip } from "@/components/base/badges/chip";
import { SearchField } from "@/components/base/search-field/search-field";
import { Pagination } from "@/components/base/pagination/pagination";
import { useAllContracts } from "@/actions/hooks/use-dashboard-insights";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/base/table/table";
import { Button } from "@/components/ui/button";
import { TableSkeleton } from "@/components/base/skeleton/presets";
import { useQuery } from "@tanstack/react-query";
import { organizationsActions } from "@/actions/organizations";
import { AssigneeStack } from "@/components/contracts/contract-access";

export const Route = createFileRoute("/(app)/contracts/" as any)({
  component: RouteComponent,
});

const PAGE_SIZE = 10;

type ProcessingStep = "all" | "pending" | "completed" | "discarded";
type TreatmentFilter = "all" | "treated" | "untreated";

function RouteComponent() {
  useHeader("Your contracts");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [processingStep, setProcessingStep] = useState<ProcessingStep>("all");
  const [treatmentFilter, setTreatmentFilter] = useState<TreatmentFilter>("all");

  // Every contract of the org, so filters and pages cover all of them, not just a loaded slice.
  const { data, isLoading, error, refetch } = useAllContracts();
  // FR-ACC-01: owners see every contract and who it's shared with; members only what they uploaded or were given.
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const isOwner = org?.role === "owner";

  const navigate = useNavigate();

  const contracts = data ?? [];

  const filteredContracts = contracts.filter((contract) => {
    const matchesSearch = contract.file_name
      .toLowerCase()
      .includes(searchQuery.toLowerCase());
    const matchesDate =
      !dateFilter || contract.created_at.startsWith(dateFilter);

    let matchesStatus = true;
    if (processingStep !== "all") {
      if (processingStep === "pending") {
        matchesStatus =
          contract.status === ContractStatus.DRAFT ||
          contract.status === ContractStatus.UNDER_REVIEW ||
          contract.status === ContractStatus.CHANGES_REQUESTED;
      } else if (processingStep === "completed") {
        matchesStatus =
          contract.status === ContractStatus.APPROVED ||
          contract.status === ContractStatus.SIGNED;
      } else if (processingStep === "discarded") {
        matchesStatus = contract.status === ContractStatus.REJECTED;
      }
    }

    let matchesTreatment = true;
    if (treatmentFilter === "treated") matchesTreatment = isTreated(contract);
    if (treatmentFilter === "untreated") matchesTreatment = !isTreated(contract);

    return matchesSearch && matchesDate && matchesStatus && matchesTreatment;
  });

  const sortedContracts = [...filteredContracts].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  // Back to page 1 whenever a filter changes (render-time reset, no effect).
  const [page, setPage] = useState(1);
  const filterKey = [searchQuery, dateFilter, processingStep, treatmentFilter].join("|");
  const [pageFilterKey, setPageFilterKey] = useState(filterKey);
  if (pageFilterKey !== filterKey) {
    setPageFilterKey(filterKey);
    setPage(1);
  }
  const totalPages = Math.max(1, Math.ceil(sortedContracts.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const offset = (current - 1) * PAGE_SIZE;
  const pageRows = sortedContracts.slice(offset, offset + PAGE_SIZE);

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <SearchField
          aria-label="Search contracts"
          placeholder="Search contracts…"
          value={searchQuery}
          onChange={setSearchQuery}
          className="flex-1"
        />
        <Input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="w-full sm:w-auto"
        />
        <Select
          aria-label="Processing step"
          selectedKey={processingStep}
          onSelectionChange={(key) => {
            const value = String(key);
            setProcessingStep(value as ProcessingStep);
          }}
          placeholder="Processing step"
          className="w-full sm:w-[180px]"
        >
          <SelectItem id="all">All steps</SelectItem>
          <SelectItem id="pending">Pending</SelectItem>
          <SelectItem id="completed">Completed</SelectItem>
          <SelectItem id="discarded">Discarded</SelectItem>
        </Select>
        <Select
          aria-label="Treatment"
          selectedKey={treatmentFilter}
          onSelectionChange={(key) => {
            const value = String(key);
            setTreatmentFilter(value as TreatmentFilter);
          }}
          placeholder="Treatment"
          className="w-full sm:w-[160px]"
        >
          <SelectItem id="all">Treated & untreated</SelectItem>
          <SelectItem id="treated">Treated</SelectItem>
          <SelectItem id="untreated">Untreated</SelectItem>
        </Select>
      </div>
      {/* Table */}
      <div className="border rounded-xl shadow-island bg-card overflow-hidden">
        {isLoading && (
          <TableSkeleton label="Loading contracts" rows={8} columns={7} />
        )}

        {error && (
          <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-destructive">Couldn't load your contracts.</p>
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        )}

        {!isLoading && !error && (
          <Table aria-label="Contracts">
            <TableHeader>
              <TableColumn className="w-12">#</TableColumn>
              <TableColumn isRowHeader>File name</TableColumn>
              <TableColumn>Category</TableColumn>
              <TableColumn>Status</TableColumn>
              <TableColumn>Treatment</TableColumn>
              {isOwner && <TableColumn>Access</TableColumn>}
              <TableColumn>Created</TableColumn>
              <TableColumn>Version</TableColumn>
            </TableHeader>
            <TableBody
              items={pageRows.map((contract, index) => ({ contract, index: offset + index }))}
              renderEmptyState={() => (
                <p className="py-12 text-center text-sm text-muted-foreground text-pretty">
                  {contracts.length === 0 && !isOwner
                    ? "No contracts yet. An owner can share contracts with you, or you can import your own."
                    : "No contracts found matching your filters."}
                </p>
              )}
            >
              {({ contract, index }) => (
                <TableRow
                  id={contract._id}
                  onAction={() => navigate({ to: "/contracts/$id", params: { id: contract._id } })}
                >
                  <TableCell className="tabular-nums text-muted-foreground">{index + 1}</TableCell>
                  <TableCell className="font-medium">
                    <span className="block max-w-xs truncate">{contract.file_name}</span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {contract.category || <span className="text-xs">Not categorized</span>}
                  </TableCell>
                  <TableCell>
                    <Chip color={STATUS_CHIP[contract.status] ?? "gray"}>{getStatusLabel(contract.status)}</Chip>
                  </TableCell>
                  <TableCell>
                    <Chip color={isTreated(contract) ? "lime" : "gray"}>
                      {isTreated(contract) ? "Treated" : "Untreated"}
                    </Chip>
                  </TableCell>
                  {isOwner && (
                    <TableCell>
                      {contract.assignees?.length ? (
                        <AssigneeStack people={contract.assignees} />
                      ) : (
                        <span className="text-xs text-muted-foreground">Owners only</span>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {format(new Date(contract.created_at), "d MMM yyyy HH:mm")}
                  </TableCell>
                  <TableCell className="font-medium tabular-nums">v{contract.version}.0.0</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </div>

      {!isLoading && !error && (
        <Pagination page={current} totalPages={totalPages} onChange={setPage} aria-label="Contracts pages" />
      )}
    </div>
  );
}
