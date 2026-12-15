/**
 * Background pay jobs: one worker per job, progress, retries with a wait,
 * FAILED after the last try, picked up again after a restart, and the pay
 * run held while a figure-changing job is open.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const handlers = vi.hoisted(() => ({ calls: [] as string[], failTimes: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/src/modules/payroll/jobs/pay-engine-job-handlers", () => ({
  payEngineJobHandlers: {
    RATE_CHANGE_RECALC: async (job: { id: string }, context: { progress: (d: number, t: number, l?: string) => Promise<void> }) => {
      handlers.calls.push(job.id);
      await context.progress(1, 2, "pay run 1");
      if (handlers.failTimes > 0) {
        handlers.failTimes -= 1;
        throw new Error("boom");
      }
      return { failedPayRunIds: [] };
    },
    POST_FOLLOW_UPS: async () => ({}),
  },
}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Background pay jobs (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let jobs: typeof import("./pay-engine-jobs");
  const org = `org_jobs_${Date.now()}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    jobs = await import("./pay-engine-jobs");
  });

  afterAll(async () => {
    await prisma.payEngineJob.deleteMany({ where: { organizationId: org } });
  });

  it("runs a queued job once and holds its pay runs until it is done", async () => {
    const id = await jobs.enqueuePayEngineJob({ organizationId: org, kind: "RATE_CHANGE_RECALC", payload: {}, payRunIds: ["run-a"] });
    expect(await jobs.payRunBusyReason({ organizationId: org, payRunId: "run-a" })).toMatch(/being recalculated/);
    expect(await jobs.payRunBusyReason({ organizationId: org, payRunId: "run-b" })).toBeNull();
    await jobs.runPayEngineJobs();
    const job = await prisma.payEngineJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe("DONE");
    expect(job.attempts).toBe(1);
    expect(handlers.calls.filter((call) => call === id)).toHaveLength(1);
    expect(await jobs.payRunBusyReason({ organizationId: org, payRunId: "run-a" })).toBeNull();
  });

  it("waits and tries again after a failure, then gives up after the last try", async () => {
    handlers.failTimes = 5;
    const id = await jobs.enqueuePayEngineJob({ organizationId: org, kind: "RATE_CHANGE_RECALC", payload: {}, payRunIds: ["run-c"] });
    await jobs.runPayEngineJobs();
    let job = await prisma.payEngineJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe("QUEUED");
    expect(job.lastError).toBe("boom");
    expect(job.runAfter.getTime()).toBeGreaterThan(Date.now() + 20_000);
    // Not due yet: a pass leaves it alone.
    await jobs.runPayEngineJobs();
    expect((await prisma.payEngineJob.findUniqueOrThrow({ where: { id } })).attempts).toBe(1);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await prisma.payEngineJob.update({ where: { id }, data: { runAfter: new Date(Date.now() - 1000) } });
      await jobs.runPayEngineJobs();
    }
    job = await prisma.payEngineJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe("FAILED");
    expect(job.attempts).toBe(3);
    const view = await jobs.getPayRunJob({ organizationId: org, payRunId: "run-c", runUpdatedAt: new Date(0) });
    expect(view?.status).toBe("FAILED");
    // Once the run is changed again (Calculate all), the old failure is not shown.
    expect(await jobs.getPayRunJob({ organizationId: org, payRunId: "run-c", runUpdatedAt: new Date(Date.now() + 1000) })).toBeNull();
    handlers.failTimes = 0;
  });

  it("picks up a job left running by a process that is gone", async () => {
    const id = await jobs.enqueuePayEngineJob({ organizationId: org, kind: "RATE_CHANGE_RECALC", payload: {}, payRunIds: [] });
    await prisma.payEngineJob.update({ where: { id }, data: { status: "RUNNING", lockedAt: new Date(Date.now() - 11 * 60 * 1000), attempts: 1 } });
    await jobs.runPayEngineJobs();
    const job = await prisma.payEngineJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe("DONE");
    expect(job.attempts).toBe(2);
  });
});
