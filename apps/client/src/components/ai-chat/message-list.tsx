import { useEffect, useRef } from "react";
import { ChatMessage } from "./message";
import type { Message } from "./types";

export function MessageList({ messages, onRetry }: { messages: Message[]; onRetry: () => void }) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const last = messages.at(-1);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
        {messages.map((message) => (
          <ChatMessage
            key={message.id}
            message={message}
            onRetry={message === last && message.error ? onRetry : undefined}
          />
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
