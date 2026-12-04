import { useEffect, useState } from "react";

/**
 * BoardUI's agent thinking indicator (free `agent-thinking`), infinity variant
 * only: an orange comet tracing a figure-eight, a shimmering label and the
 * real time spent waiting. The label is the backend's latest tool call, or
 * "Thinking" before the first one arrives.
 */

const PATH = "M28 14C33 5 47 5 47 14C47 23 33 23 28 14C23 5 9 5 9 14C9 23 23 23 28 14Z";

export function AgentThinking({ label = "Thinking" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2.5 text-sm text-muted-foreground">
      <svg aria-hidden viewBox="0 0 56 28" className="-mx-1 h-4 w-8 shrink-0 text-primary">
        <path d={PATH} fill="none" stroke="currentColor" strokeWidth={2.75} opacity={0.2} />
        <path
          d={PATH}
          pathLength={100}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.75}
          strokeLinecap="round"
          strokeDasharray="11 89"
          className="agent-thinking-comet"
        />
      </svg>
      <span className="agent-thinking-label font-medium">{label}</span>
      <ElapsedTimer />
    </div>
  );
}

function ElapsedTimer() {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = performance.now();
    const id = window.setInterval(() => setElapsed((performance.now() - started) / 1000), 100);
    return () => window.clearInterval(id);
  }, []);

  return <span className="font-mono text-xs tabular-nums">{elapsed.toFixed(1)}s</span>;
}
