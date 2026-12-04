import { useContracts } from "@/actions/hooks/use-contracts";
import { Select, SelectItem } from "@/components/base/select/select";

const ALL_POLICIES = "__all__";

export function ContractPicker({
  contractId,
  disabled,
  onChange,
}: {
  contractId?: string;
  disabled?: boolean;
  onChange: (contractId: string | undefined) => void;
}) {
  const { data: contracts } = useContracts({ limit: 100 });

  return (
    <Select
      aria-label="Ask about"
      selectedKey={contractId || ALL_POLICIES}
      onSelectionChange={(key) => {
        const v = String(key);
        onChange(v === ALL_POLICIES ? undefined : v);
      }}
      placeholder="All my policies"
      className="w-56"
      triggerClassName="bg-card"
      isDisabled={disabled}
    >
      <SelectItem id={ALL_POLICIES}>All my policies</SelectItem>
      {(contracts || []).map((c) => (
        <SelectItem key={c._id} id={c._id}>
          {c.file_name}
        </SelectItem>
      ))}
    </Select>
  );
}
