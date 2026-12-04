import type { ChatSession } from "@/actions/chat";
import { Select, SelectItem } from "@/components/base/select/select";

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" });
}

// The user's saved conversations: pick one to reopen it (with the contract it was about).
export function SessionPicker({
  sessionId,
  sessions,
  isLoading,
  isError,
  disabled,
  onChange,
}: {
  sessionId?: string;
  sessions?: ChatSession[];
  isLoading: boolean;
  isError: boolean;
  disabled?: boolean;
  onChange: (session: ChatSession) => void;
}) {
  const empty = !isLoading && !isError && !sessions?.length;
  const reason = isError
    ? "Your conversation history couldn't be loaded"
    : empty
      ? "No saved conversations yet: your first question starts one"
      : undefined;
  const current = sessions?.find((s) => s.id === sessionId);
  const placeholder = isLoading ? "Loading history…" : isError ? "History unavailable" : "History";

  return (
    <div title={reason ?? current?.title}>
      <Select
        aria-label="Conversation history"
        selectedKey={sessionId ?? null}
        onSelectionChange={(key) => {
          const picked = sessions?.find((s) => s.id === String(key));
          if (picked) onChange(picked);
        }}
        placeholder={placeholder}
        isDisabled={disabled || isLoading || isError || empty}
        className="w-64"
        triggerClassName="bg-card"
        popoverClassName="max-w-md"
        // The trigger shows the title only; the list adds the scope and date.
        renderValue={({ isPlaceholder, selectedText }) => (
          <span className="min-w-0 truncate">{isPlaceholder ? placeholder : selectedText}</span>
        )}
      >
        {(sessions || []).map((s) => (
          <SelectItem key={s.id} id={s.id} textValue={s.title}>
            <span className="flex min-w-0 flex-col">
              <span className="truncate">{s.title}</span>
              <span className="text-xs text-muted-foreground">
                {s.contract_name ?? "All policies"} · {shortDate(s.updated_at)}
              </span>
            </span>
          </SelectItem>
        ))}
      </Select>
    </div>
  );
}
