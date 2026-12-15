/**
 * Pay engine step 2: background pay jobs.
 *
 * Slow payroll work (recalculating open pay runs after a rate change, the
 * follow-ups after posting) is written to payroll.pay_engine_jobs and done
 * after the page has answered, so nobody waits on a spinner. Each job:
 *  - is claimed by one worker at a time (FOR UPDATE SKIP LOCKED);
 *  - reports progress the pay run page shows;
 *  - is tried again on failure (30 s, 2 min, 5 min), then marked FAILED;
 *  - is picked up again after a restart (a job left RUNNING by a process
 *    that is gone goes back to the queue).
 *
 * Work is started right after the request that queued it (next/server
 * `after`), and a light poller started with the server catches anything
 * left over. It runs whether or not the scheduled jobs are switched on.
 */
import { after } from "next/server";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  HOLDING_JOB_KINDS,
  PAY_RUN_NOTICE_KINDS,
  STALE_AFTER_MS,
  retryDelayMs,
  type PayEngineJobKind,
  type PayRunJobView,
} from "@/src/modules/payroll/lib/pay-engine-job-status";
import { BUSY_RECALCULATING_REASON } from "@/src/modules/payroll/lib/pay-run-moves";

export type PayEngineJobRow = {
  id: string;
  organizationId: string;
  kind: string;
  payload: Prisma.JsonValue;
  payRunIds: string[];
  result: Prisma.JsonValue | null;
  attempts: number;
  maxAttempts: number;
  createdById: string | null;
};

export type PayEngineJobContext = {
  /** Record progress (also shows the job is alive). */
  progress(done: number, total: number, label?: string | null): Promise<void>;
  /** Save partial results, so a retry can skip steps already done. */
  saveResult(result: Record<string, unknown>): Promise<void>;
};

export type PayEngineJobHandler = (job: PayEngineJobRow, context: PayEngineJobContext) => Promise<Record<string, unknown>>;

const POLL_MS = 20_000;
/** How often open pay runs are checked against today's pay data (step 3). */
const INPUTS_CHECK_MS = 5 * 60 * 1000;

const globalScope = globalThis as typeof globalThis & {
  __qnxusPayEngineJobs?: { running: boolean; again: boolean; started: boolean; startedAt: Date; checking: boolean };
};

function state() {
  globalScope.__qnxusPayEngineJobs ??= { running: false, again: false, started: false, startedAt: new Date(), checking: false };
  return globalScope.__qnxusPayEngineJobs;
}

export async function enqueuePayEngineJob(input: {
  organizationId: string;
  kind: PayEngineJobKind;
  payload: Record<string, unknown>;
  payRunIds?: string[];
  createdById?: string | null;
}): Promise<string> {
  const job = await prisma.payEngineJob.create({
    data: {
      organizationId: input.organizationId,
      kind: input.kind,
      payload: input.payload as Prisma.InputJsonValue,
      payRunIds: input.payRunIds ?? [],
      progressTotal: input.payRunIds?.length ?? 0,
      createdById: input.createdById ?? null,
    },
    select: { id: true },
  });
  kickPayEngineJobs();
  return job.id;
}

/** Start the queue once the current request has answered (or now, outside a request). */
export function kickPayEngineJobs(): void {
  try {
    after(() => runPayEngineJobs());
  } catch {
    void runPayEngineJobs();
  }
}

/** The poller: started once per server process. */
export function startPayEngineJobRunner(): void {
  const current = state();
  if (current.started) return;
  current.started = true;
  current.startedAt = new Date();
  const tick = () => void runPayEngineJobs();
  setTimeout(tick, 5_000).unref?.();
  setInterval(tick, POLL_MS).unref?.();
  setTimeout(() => void runInputsCheck(), 60_000).unref?.();
  setInterval(() => void runInputsCheck(), INPUTS_CHECK_MS).unref?.();
}

/** Step 3: compare open pay runs with today's pay data (one pass at a time). */
export async function runInputsCheck(): Promise<void> {
  const current = state();
  if (current.checking) return;
  current.checking = true;
  try {
    const { checkOpenRunInputs } = await import("@/src/modules/payroll/jobs/check-pay-inputs");
    await checkOpenRunInputs();
  } catch (error) {
    console.error("[pay-inputs] check failed:", error);
  } finally {
    current.checking = false;
  }
}

/**
 * Work through the queue, one job at a time in this process. Safe to call
 * often: overlapping calls fold into the one already running.
 */
export async function runPayEngineJobs(options: { maxJobs?: number } = {}): Promise<number> {
  const current = state();
  if (current.running) {
    current.again = true;
    return 0;
  }
  current.running = true;
  let done = 0;
  try {
    do {
      current.again = false;
      await requeueAbandonedJobs(current.startedAt);
      for (let index = 0; index < (options.maxJobs ?? 20); index += 1) {
        const job = await claimNextJob();
        if (!job) break;
        await runOneJob(job);
        done += 1;
      }
    } while (current.again);
  } catch (error) {
    console.error("[pay-engine-jobs] queue pass failed:", error);
  } finally {
    current.running = false;
  }
  return done;
}

/** RUNNING jobs whose worker is gone: from before this process started, or silent too long. */
async function requeueAbandonedJobs(processStartedAt: Date): Promise<void> {
  const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
  await prisma.payEngineJob.updateMany({
    where: {
      status: "RUNNING",
      OR: [{ lockedAt: null }, { lockedAt: { lt: processStartedAt } }, { lockedAt: { lt: staleBefore } }],
    },
    data: { status: "QUEUED", lockedAt: null },
  });
}

async function claimNextJob(): Promise<PayEngineJobRow | null> {
  const rows = await prisma.$queryRaw<PayEngineJobRow[]>`
    UPDATE "payroll"."pay_engine_jobs"
    SET "status" = 'RUNNING', "lockedAt" = NOW(), "startedAt" = COALESCE("startedAt", NOW()),
        "attempts" = "attempts" + 1, "updatedAt" = NOW()
    WHERE "id" = (
      SELECT "id" FROM "payroll"."pay_engine_jobs"
      WHERE "status" = 'QUEUED' AND "runAfter" <= NOW()
      ORDER BY "createdAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "organizationId", "kind", "payload", "payRunIds", "result", "attempts", "maxAttempts", "createdById"`;
  return rows[0] ?? null;
}

async function runOneJob(job: PayEngineJobRow): Promise<void> {
  let partial: Record<string, unknown> = isRecord(job.result) ? job.result : {};
  const context: PayEngineJobContext = {
    async progress(done, total, label) {
      await prisma.payEngineJob.update({
        where: { id: job.id },
        data: { progressDone: done, progressTotal: total, progressLabel: label ?? null, lockedAt: new Date() },
      });
    },
    async saveResult(result) {
      partial = { ...partial, ...result };
      await prisma.payEngineJob.update({
        where: { id: job.id },
        data: { result: partial as Prisma.InputJsonValue, lockedAt: new Date() },
      });
    },
  };
  try {
    const { payEngineJobHandlers } = await import("@/src/modules/payroll/jobs/pay-engine-job-handlers");
    const handler = payEngineJobHandlers[job.kind as PayEngineJobKind];
    if (!handler) throw new Error(`Unknown job kind ${job.kind}`);
    const result = await handler({ ...job, result: partial as Prisma.JsonValue }, context);
    await prisma.payEngineJob.update({
      where: { id: job.id },
      data: {
        status: "DONE",
        result: { ...partial, ...result } as Prisma.InputJsonValue,
        progressLabel: null,
        lastError: null,
        lockedAt: null,
        finishedAt: new Date(),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[pay-engine-jobs] ${job.kind} ${job.id} try ${job.attempts} failed:`, error);
    const giveUp = job.attempts >= job.maxAttempts;
    await prisma.payEngineJob.update({
      where: { id: job.id },
      data: giveUp
        ? { status: "FAILED", lastError: message.slice(0, 500), lockedAt: null, finishedAt: new Date() }
        : {
            status: "QUEUED",
            lastError: message.slice(0, 500),
            lockedAt: null,
            runAfter: new Date(Date.now() + retryDelayMs(job.attempts)),
          },
    });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The latest figure-changing job that covers this run, for its page: one
 * waiting or running, or the last one if it failed this run after the run
 * was last changed.
 */
export async function getPayRunJob(input: {
  organizationId: string;
  payRunId: string;
  runUpdatedAt: Date;
}): Promise<PayRunJobView | null> {
  const job = await prisma.payEngineJob.findFirst({
    where: {
      organizationId: input.organizationId,
      kind: { in: [...PAY_RUN_NOTICE_KINDS] },
      payRunIds: { has: input.payRunId },
    },
    orderBy: { createdAt: "desc" },
    select: {
      kind: true,
      status: true,
      progressDone: true,
      progressTotal: true,
      progressLabel: true,
      lastError: true,
      payload: true,
      result: true,
      createdAt: true,
      finishedAt: true,
    },
  });
  if (!job) return null;
  const result = isRecord(job.result) ? job.result : {};
  const payload = isRecord(job.payload) ? job.payload : {};
  const failedIds = Array.isArray(result.failedPayRunIds) ? result.failedPayRunIds : [];
  const finished = job.status === "DONE" || job.status === "FAILED";
  // A finished job's news lasts until the run changes again (e.g. Calculate all).
  const seenAt = job.kind === "INPUTS_CHANGED" ? job.createdAt : job.finishedAt;
  if (finished && (!seenAt || seenAt < input.runUpdatedAt)) return null;
  const changes = Array.isArray(result.changes) ? result.changes : Array.isArray(payload.changes) ? payload.changes : [];
  return {
    kind: job.kind as PayEngineJobKind,
    status: job.status,
    progressDone: job.progressDone,
    progressTotal: job.progressTotal,
    progressLabel: job.progressLabel,
    lastError: job.lastError,
    failedThisRun: failedIds.includes(input.payRunId),
    changes: changes.map(String),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}

/** Why the run is held right now, or null. The page and the actions both ask. */
export async function payRunBusyReason(input: { organizationId: string; payRunId: string }): Promise<string | null> {
  const active = await prisma.payEngineJob.findFirst({
    where: {
      organizationId: input.organizationId,
      kind: { in: [...HOLDING_JOB_KINDS] },
      status: { in: ["QUEUED", "RUNNING"] },
      payRunIds: { has: input.payRunId },
    },
    select: { id: true },
  });
  return active ? BUSY_RECALCULATING_REASON : null;
}
