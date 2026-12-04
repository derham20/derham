import type { ChatSession } from "@/actions/chat";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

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
    <Select
      value={sessionId ?? ""}
      onValueChange={(id) => {
        const picked = sessions?.find((s) => s.id === id);
        if (picked) onChange(picked);
      }}
      disabled={disabled || isLoading || isError || empty}
    >
      <SelectTrigger className="w-64" aria-label="Conversation history" title={reason ?? current?.title}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {(sessions || []).map((s) => (
          <SelectItem key={s.id} value={s.id}>
            <span className="truncate">{s.title}</span>
            {/* In the list only: the trigger shows the title */}
            <span className="text-xs text-muted-foreground shrink-0 in-data-[slot=select-value]:hidden">
              {s.contract_name ?? "All policies"} · {shortDate(s.updated_at)}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
