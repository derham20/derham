import {
  done,
  findContract,
  mock,
  mockClausesFor,
  mockError,
  mockFindings,
  mockMetrics,
  newId,
} from "./mock-data";

export type JobStatus = "pending" | "running" | "completed" | "failed";

export interface JobUpdate<TResult = unknown> {
  job_id: string;
  status: JobStatus;
  progress: number;
  stage_message: string | null;
  result: TResult | null;
  error: string | null;
}

// Results of mock jobs, keyed by job id, so resumeJob can replay them.
const jobResults = new Map<string, unknown>();

/** Runs a mock job's work synchronously, keyed by the endpoint the real job used. */
export function runMockJob(endpoint: string): unknown {
  let m = endpoint.match(/^\/contract\/([^/]+)\/extract-clauses$/);
  if (m) {
    const contract = findContract(m[1]);
    contract.clauses = mockClausesFor(contract.content ?? "");
    contract.extraction = done();
    return { clauses: contract.clauses };
  }
  m = endpoint.match(/^\/contract\/([^/]+)\/compliance-check$/);
  if (m) {
    const contract = findContract(m[1]);
    Object.assign(contract, {
      findings: mockFindings,
      risks: mockFindings,
      metrics: mockMetrics,
      compliance_score: mockMetrics.overall_score,
      executive_summary: "Mock analysis: payment terms and data protection need attention.",
      recommendation: "Revise before approval.",
      compliance: done(),
    });
    return {
      status: "completed",
      compliance_score: mockMetrics.overall_score,
      findings: mockFindings,
      metrics: mockMetrics,
      executive_summary: contract.executive_summary,
      recommendation: contract.recommendation,
      required_actions: mockFindings.flatMap((f) => f.remediation_actions.map((a) => a.description)),
    };
  }
  if (endpoint === "/templates/discover") {
    return { candidates: [], sources: [] };
  }
  throw mockError(`No mock for job ${endpoint}`, 404);
}

export const jobsActions = {
  /** Yields a few mock progress updates, then the job's stored result. */
  async *streamJob<TResult = unknown>(
    jobId: string
  ): AsyncGenerator<JobUpdate<TResult>> {
    const base = { job_id: jobId, result: null, error: null };
    for (const progress of [10, 40, 75]) {
      yield await mock({ ...base, status: "running" as const, progress, stage_message: "Working…" }, 400);
    }
    if (!jobResults.has(jobId)) {
      yield { ...base, status: "failed", progress: 100, stage_message: null, error: "Job not found" };
      return;
    }
    yield {
      ...base,
      status: "completed",
      progress: 100,
      stage_message: "Done",
      result: structuredClone(jobResults.get(jobId)) as TResult,
    };
  },

  async runJob<TResult = unknown>(
    endpoint: string,
    onUpdate?: (update: JobUpdate<TResult>) => void,
    onJobId?: (jobId: string) => void,
    _body?: unknown
  ): Promise<TResult> {
    const jobId = newId("job");
    jobResults.set(jobId, runMockJob(endpoint));
    onJobId?.(jobId);
    return this.resumeJob(jobId, onUpdate);
  },

  async resumeJob<TResult = unknown>(
    jobId: string,
    onUpdate?: (update: JobUpdate<TResult>) => void
  ): Promise<TResult> {
    let final: JobUpdate<TResult> | null = null;
    for await (const update of this.streamJob<TResult>(jobId)) {
      onUpdate?.(update);
      if (update.status === "completed" || update.status === "failed") {
        final = update;
      }
    }

    if (!final || final.status === "failed") {
      throw new Error(final?.error || "Job failed");
    }
    return final.result as TResult;
  },
};
