import { Accordion } from "@/components/ui/accordion";
import { CircleNotchIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import {
  usePolicies,
  useUpdatePolicy,
  usePolicyFacets,
} from "@/actions/hooks/use-policies";
import { currentUserQueryOptions } from "@/routes/(app)/route";
import { PolicyStatus } from "@/actions/policies";
import { useState } from "react";
import { toast } from "sonner";
import { PolicyStatusDialog } from "./policy-status-dialog";
import { PolicyItem } from "./policy-item";
import { motion } from "motion/react";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/base/select/select";

const ANY_VALUE = "__any__";

export function PoliciesList({ onEdit }: { onEdit: (policyId: string) => void }) {
  const [country, setCountry] = useState("");
  const [policyType, setPolicyType] = useState("");
  const { data: facets } = usePolicyFacets();
  const { data: currentUser } = useQuery(currentUserQueryOptions);
  const {
    data: policies,
    isLoading,
    error,
  } = usePolicies(
    {
      country: country || undefined,
      policy_type: policyType || undefined,
      // "My library" — only the current user's own created/imported
      // policies, never the global discovery pool.
      created_by: currentUser?.email,
    },
    { enabled: !!currentUser?.email }
  );
  const updatePolicy = useUpdatePolicy();
  const [selectedPolicy, setSelectedPolicy] = useState<{
    id: string;
    currentStatus: PolicyStatus;
  } | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleStatusChange = async (newStatus: PolicyStatus) => {
    if (!selectedPolicy) return;

    try {
      await updatePolicy.mutateAsync({
        id: selectedPolicy.id,
        data: {
          status: newStatus,
        },
      });
      toast.success(`Policy status changed to ${newStatus}`);
      setIsDialogOpen(false);
      setSelectedPolicy(null);
    } catch (error) {
      toast.error("Failed to update policy status");
    }
  };

  const openStatusDialog = (policyId: string, currentStatus: PolicyStatus) => {
    setSelectedPolicy({ id: policyId, currentStatus });
    setIsDialogOpen(true);
  };

  return (
    <>
      <PolicyStatusDialog
        isOpen={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        currentStatus={selectedPolicy?.currentStatus}
        onStatusChange={handleStatusChange}
        isPending={updatePolicy.isPending}
      />

      <div className="px-6 py-4 border rounded-xl shadow-island bg-card min-h-[calc(90vh-5rem)] mb-2 flex flex-col">
        <div className="flex flex-wrap items-end gap-4 pb-4 border-b mb-2">
          <div className="w-48">
            <Label className="mb-2 block text-xs">Field / Domain</Label>
            <Select
              aria-label="Field"
              selectedKey={policyType || ANY_VALUE}
              onSelectionChange={(key) => {
                const v = String(key);
                setPolicyType(v === ANY_VALUE ? "" : v);
              }}
              placeholder="Any field"
              className="w-full"
              triggerClassName="bg-muted"
            >
              <SelectItem id={ANY_VALUE}>Any field</SelectItem>
              {(facets?.policy_types || []).map((type) => (
                <SelectItem key={type} id={type}>
                  {type}
                </SelectItem>
              ))}
            </Select>
          </div>
          <div className="w-48">
            <Label className="mb-2 block text-xs">Country</Label>
            <Select
              aria-label="Country"
              selectedKey={country || ANY_VALUE}
              onSelectionChange={(key) => {
                const v = String(key);
                setCountry(v === ANY_VALUE ? "" : v);
              }}
              placeholder="Any country"
              className="w-full"
              triggerClassName="bg-muted"
            >
              <SelectItem id={ANY_VALUE}>Any country</SelectItem>
              {(facets?.countries || []).map((c) => (
                <SelectItem key={c} id={c}>
                  {c}
                </SelectItem>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          {isLoading && (
            <div className="flex items-center justify-center py-12">
              <CircleNotchIcon className="size-6 animate-spin text-muted-foreground" />
            </div>
          )}

          {error && (
            <div className="p-12 border border-dashed rounded-lg text-center">
              <p className="text-destructive">Failed to load policies</p>
            </div>
          )}

          {!isLoading && !error && policies && policies.length === 0 && (
            <div className="p-12 border border-dashed rounded-lg text-center">
              <p className="text-muted-foreground">
                No policies yet. Create your first policy to get started.
              </p>
            </div>
          )}

          {!isLoading && !error && policies && policies.length > 0 && (
            <Accordion type="single" collapsible>
              {policies.map((policy, index) => (
                <motion.div
                  key={policy.id}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.2,
                    ease: "easeInOut",
                    delay: index * 0.075,
                  }}
                >
                  <PolicyItem
                    policy={policy}
                    onEdit={onEdit}
                    onChangeStatus={openStatusDialog}
                  />
                </motion.div>
              ))}
            </Accordion>
          )}
        </div>
      </div>
    </>
  );
}
