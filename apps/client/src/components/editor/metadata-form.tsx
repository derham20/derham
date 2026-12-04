import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/base/select/select";
import { Button } from "@/components/ui/button";
import { BrainIcon, ClockCounterClockwiseIcon, RobotIcon } from "@phosphor-icons/react";

interface DraftMetadata {
  title: string;
  category: string;
}

interface MetadataFormProps {
  metadata: DraftMetadata;
  onMetadataChange: (metadata: DraftMetadata) => void;
  onTemplatesClick: () => void;
  showSuggestions: boolean;
  onShowSuggestionsChange: (showSuggestions: boolean) => void;
}

export function MetadataForm({
  metadata,
  onMetadataChange,
  onTemplatesClick,
  showSuggestions,
  onShowSuggestionsChange,
}: MetadataFormProps) {
  return (
    <div className="p-4 border rounded-xl shadow-island bg-card">
      <div className="mb-3">
        <h3 className="font-title font-bold text-lg flex items-center gap-2">
          Contract Details
        </h3>
        <p className="text-xs text-muted-foreground mb-3">
          Enter the details of the contract you are drafting.
        </p>
      </div>
      <div className="flex gap-3">
        <Input
          placeholder="Contract title"
          value={metadata.title}
          onChange={(e) =>
            onMetadataChange({ ...metadata, title: e.target.value })
          }
          className="max-w-xs"
        />

        <Select
          aria-label="Category"
          selectedKey={metadata.category}
          onSelectionChange={(key) => {
            const value = String(key);
            onMetadataChange({ ...metadata, category: value });
          }}
          placeholder="Category"
        >
          <SelectItem id="Credit Facility">Credit Facility</SelectItem>
          <SelectItem id="Security">Security</SelectItem>
          <SelectItem id="Islamic Finance">Islamic Finance</SelectItem>
          <SelectItem id="Real Estate">Real Estate</SelectItem>
          <SelectItem id="Employment">Employment</SelectItem>
          <SelectItem id="Commercial">Commercial</SelectItem>
          <SelectItem id="Procurement">Procurement</SelectItem>
        </Select>

        <Button
          variant="outline"
          onClick={onTemplatesClick}
          className="justify-start ms-auto"
        >
          <ClockCounterClockwiseIcon className="size-4" /> Templates
        </Button>
        <Button
          variant="outline"
          onClick={() => onShowSuggestionsChange(!showSuggestions)}
        >
          {showSuggestions ? (
            <RobotIcon className="size-4" />
          ) : (
            <BrainIcon className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
