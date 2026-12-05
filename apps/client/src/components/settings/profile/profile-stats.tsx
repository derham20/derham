import { useQuery } from "@tanstack/react-query";
import { contractActions } from "@/actions/contracts";
import { usePolicies } from "@/actions/hooks/use-policies";
import { PolicyStatus } from "@/actions/policies";
import { ContractStatus } from "@/actions/contracts";
import { organizationsActions } from "@/actions/organizations";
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

  // FR-WF-02: for an owner or a legal reviewer, the contracts waiting for their review decision.
  const { data: org } = useQuery({ queryKey: ["org", "me"], queryFn: organizationsActions.getMyOrg });
  const isReviewer = org?.role === "owner" || org?.role === "legal";
  const { data: underReview, isLoading: approvalsLoading } = useQuery({
    queryKey: ["contracts", "list", { status: ContractStatus.UNDER_REVIEW, limit: 100 }],
    queryFn: () => contractActions.listContracts({ status: ContractStatus.UNDER_REVIEW, limit: 100 }),
    enabled: isReviewer,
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
    ...(isReviewer
      ? [{ value: approvalsLoading ? "…" : (underReview?.length ?? 0), label: "Awaiting Your Review" }]
      : []),
  ];

  return (
    <div className={stats.length === 3 ? "grid grid-cols-3 gap-4" : "grid grid-cols-2 gap-4"}>
      {stats.map((stat) => (
        <div key={stat.label} className="p-6 border rounded-xl shadow-island bg-card">
          <div className="text-3xl font-bold">{stat.value}</div>
          <p className="text-sm text-muted-foreground mt-1">{stat.label}</p>
        </div>
      ))}
    </div>
  );
}
