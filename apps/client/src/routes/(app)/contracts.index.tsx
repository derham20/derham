import { useHeader } from "@/stores/header";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CircleNotchIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { format } from "date-fns";
import { useInfiniteContracts } from "@/actions/hooks/use-contracts";
import { ContractStatus } from "@/actions/contracts";
import { getStatusLabel, isTreated, STATUS_CHIP } from "@/lib/contract-status";
import { Chip } from "@/components/base/badges/chip";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/base/table/table";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/(app)/contracts/" as any)({
  component: RouteComponent,
});

type ProcessingStep = "all" | "pending" | "completed" | "discarded";
type TreatmentFilter = "all" | "treated" | "untreated";

function RouteComponent() {
  useHeader("Your contracts");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [processingStep, setProcessingStep] = useState<ProcessingStep>("all");
  const [treatmentFilter, setTreatmentFilter] = useState<TreatmentFilter>("all");

  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteContracts();

  const navigate = useNavigate();

  // Flatten all pages into a single array
  const contracts = data?.pages.flat() || [];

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
          contract.status === ContractStatus.UNDER_REVIEW;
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

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search contracts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <Input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="w-full sm:w-auto"
        />
        <Select
          value={processingStep}
          onValueChange={(value) => setProcessingStep(value as ProcessingStep)}
        >
          <SelectTrigger className="w-full sm:w-[180px]">
            <SelectValue placeholder="Processing step" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All steps</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="discarded">Discarded</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={treatmentFilter}
          onValueChange={(value) => setTreatmentFilter(value as TreatmentFilter)}
        >
          <SelectTrigger className="w-full sm:w-[160px]">
            <SelectValue placeholder="Treatment" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Treated & untreated</SelectItem>
            <SelectItem value="treated">Treated</SelectItem>
            <SelectItem value="untreated">Untreated</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {/* Table */}
      <div className="border rounded-xl shadow-island bg-card overflow-hidden">
        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <CircleNotchIcon className="size-6 animate-spin text-muted-foreground" />
          </div>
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
              <TableColumn>Created</TableColumn>
              <TableColumn>Version</TableColumn>
            </TableHeader>
            <TableBody
              items={sortedContracts.map((contract, index) => ({ contract, index }))}
              renderEmptyState={() => (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  No contracts found matching your filters.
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
                  <TableCell className="text-muted-foreground">{contract.category || "—"}</TableCell>
                  <TableCell>
                    <Chip color={STATUS_CHIP[contract.status] ?? "gray"}>{getStatusLabel(contract.status)}</Chip>
                  </TableCell>
                  <TableCell>
                    <Chip color={isTreated(contract) ? "lime" : "gray"}>
                      {isTreated(contract) ? "Treated" : "Untreated"}
                    </Chip>
                  </TableCell>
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

      {/* Load More Button */}
      {hasNextPage && (
        <div className="flex justify-center mt-6">
          <Button
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            variant="outline"
          >
            {isFetchingNextPage ? (
              <>
                <CircleNotchIcon className="size-4 mr-2 animate-spin" />
                Loading...
              </>
            ) : (
              "Load More"
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
