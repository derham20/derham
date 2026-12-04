import { useQuery } from "@tanstack/react-query";
import { contractActions } from "@/actions/contracts";
import { usePolicies } from "@/actions/hooks/use-policies";
import { PolicyStatus } from "@/actions/policies";
import { approvalsActions } from "@/actions/approvals";
import { currentUserQueryOptions } from "@/routes/(app)/route";

export function ProfileStats() {
  const { data: user } = useQuery(currentUserQueryOptions);

  const { data: contractStats, isLoading: contractsLoading } = useQuery({
    queryKey: ["contracts", "stats"],
    queryFn: () => contractActions.getDashboardStats(),
  });
  const contractsManaged = contractStats?.myContracts;

  const { data: policies, isLoading: policiesLoading } = usePolicies(
    { status: PolicyStatus.ACTIVE, created_by: user?.email },
    { enabled: !!user?.email }
  );

  const { data: pendingApprovals, isLoading: approvalsLoading } = useQuery({
    queryKey: ["approvals", "mine", "pending-count"],
    queryFn: approvalsActions.getMinePendingCount,
  });

  const stats = [
    {
      value: contractsLoading ? "…" : (contractsManaged ?? 0),
      label: "Contracts Managed",
    },
    {
      value: policiesLoading ? "…" : (policies?.length ?? 0),
      label: "Active Policies",
    },
    {
      value: approvalsLoading ? "…" : (pendingApprovals?.count ?? 0),
      label: "Pending Approvals",
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-4">
      {stats.map((stat) => (
        <div key={stat.label} className="p-6 border rounded-xl shadow-island bg-card">
          <div className="text-3xl font-bold">{stat.value}</div>
          <p className="text-sm text-muted-foreground mt-1">{stat.label}</p>
        </div>
      ))}
    </div>
  );
}
