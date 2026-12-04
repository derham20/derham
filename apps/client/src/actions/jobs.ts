import { api, BASE_URL } from "./api";

export type JobStatus = "pending" | "running" | "completed" | "failed";

export interface JobUpdate<TResult = unknown> {
  job_id: string;
  status: JobStatus;
  progress: number;
  stage_message: string | null;
  result: TResult | null;
  error: string | null;
}

const isTerminal = (u: JobUpdate) => u.status === "completed" || u.status === "failed";

export const jobsActions = {
  /**
   * Live JobUpdates from the server (SSE, FR-PIPE-02). The server sends the
   * current state first, so this also resumes a job after a page reload.
   */
  async *streamJob<TResult = unknown>(jobId: string): AsyncGenerator<JobUpdate<TResult>> {
    const source = new EventSource(`${BASE_URL}/jobs/${jobId}/stream`, { withCredentials: true });
    const queue: JobUpdate<TResult>[] = [];
    let closed = false;
    let wake: (() => void) | null = null;

    source.onmessage = (e) => {
      queue.push(JSON.parse(e.data));
      wake?.();
    };
    // EventSource retries transient drops by itself; CLOSED means it gave up (e.g. 404, 401).
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) {
        closed = true;
        wake?.();
      }
    };

    try {
      while (true) {
        const update = queue.shift();
        if (update) {
          yield update;
          if (isTerminal(update)) return;
          continue;
        }
        if (closed) throw new Error("Lost the connection to this job. Reload to check its status.");
        await new Promise<void>((resolve) => (wake = resolve));
        wake = null;
      }
    } finally {
      source.close();
    }
  },

  /** Starts a job (POST endpoint → { job_id }) and follows it to the end. */
  async runJob<TResult = unknown>(
    endpoint: string,
    onUpdate?: (update: JobUpdate<TResult>) => void,
    onJobId?: (jobId: string) => void,
    body?: unknown
  ): Promise<TResult> {
    const { job_id } = await api.post<{ job_id: string }>(endpoint, body);
    onJobId?.(job_id);
    return this.resumeJob(job_id, onUpdate);
  },

  async resumeJob<TResult = unknown>(
    jobId: string,
    onUpdate?: (update: JobUpdate<TResult>) => void
  ): Promise<TResult> {
    let final: JobUpdate<TResult> | null = null;
    for await (const update of this.streamJob<TResult>(jobId)) {
      onUpdate?.(update);
      if (isTerminal(update)) final = update;
    }
    if (!final || final.status === "failed") {
      throw new Error(final?.error || "Job failed");
    }
    return final.result as TResult;
  },
};
