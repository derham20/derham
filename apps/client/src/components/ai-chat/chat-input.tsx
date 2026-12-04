import { ArrowUpIcon, StopIcon } from "@phosphor-icons/react";
import type { RefObject } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ComposerLoader } from "./composer-loader";

interface ChatInputProps {
  input: string;
  setInput: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  isSending: boolean;
  disabled?: boolean;
  disabledReason?: string;
  inputRef: RefObject<HTMLInputElement | null>;
}

/** The composer: a pill with the question and one round action, lit up by
 *  the composer loader while the assistant answers. */
export function ChatInput({
  input,
  setInput,
  onSend,
  onStop,
  isSending,
  disabled,
  disabledReason,
  inputRef,
}: ChatInputProps) {
  const roundButton =
    "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:ring-[3px] focus-visible:ring-orange-700/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";

  const sendButton = (
    <button
      type="submit"
      aria-label="Send message"
      disabled={!input.trim() || disabled}
      className={cn(roundButton, "bg-primary text-foreground hover:bg-primary/90")}
    >
      <ArrowUpIcon weight="bold" className="size-4" />
    </button>
  );

  return (
    <ComposerLoader active={isSending}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
        className="flex h-[52px] items-center gap-2.5 p-2 ps-5"
      >
        <label htmlFor="chat-input" className="sr-only">
          Message
        </label>
        <input
          id="chat-input"
          ref={inputRef}
          dir="auto"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={disabled ? (disabledReason ?? "AI chat is unavailable right now") : "Ask about your contracts or policies…"}
          disabled={disabled}
          autoComplete="off"
          className="h-5 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />

        {isSending ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop answering"
            className={cn(roundButton, "bg-muted text-foreground hover:bg-muted/70")}
          >
            <StopIcon weight="fill" className="size-4" />
          </button>
        ) : disabled && disabledReason ? (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button gets no pointer events, so the tooltip hangs off a wrapper. */}
              <span tabIndex={0}>{sendButton}</span>
            </TooltipTrigger>
            <TooltipContent>{disabledReason}</TooltipContent>
          </Tooltip>
        ) : (
          sendButton
        )}
      </form>
    </ComposerLoader>
  );
}
