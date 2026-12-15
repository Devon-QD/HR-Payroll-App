/**
 * Pay engine step 3: keep open pay runs current.
 *
 * Every few minutes the engine works out each open run's figures again
 * from today's pay data (salary, TD1, leave, recurring items, overrides,
 * expenses: whatever the calculator reads), without saving them, and
 * compares them amount by amount with the stored payslips. This catches a
 * change wherever it was made, with no list of tables to keep up to date.
 *
 *  - A draft that no longer matches is recalculated in the background, and
 *    its page says what changed and when.
 *  - An approved run is never changed behind the approver's back: its page
 *    says what changed, and posting waits until someone presses Calculate
 *    all (which clears the approval).
 *
 * Correction runs are left alone: they pay a difference against a posted run.
 */
import { prisma } from "@/lib/prisma";
import { withPayslipOrganization } from "@/src/modules/payroll/data/get-payslip-appearance";
import { enqueuePayEngineJob, payRunBusyReason } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import { filterIncludedPayRunRows } from "@/src/modules/payroll/lib/pay-run-membership";
import { loadPayrollOrganizationName } from "@/src/modules/payroll/services/sync-correction-delta-lines";
import { payRunInclude } from "@/src/modules/payroll/services/recalculate-after-tax-change";
import {
  buildRegularRunSnapshots,
  describeRunChanges,
} from "@/src/modules/payroll/services/recalculate-draft-pay-run";

/** A refresh that keeps finding the same change is stopped, not repeated forever. */
const REPEAT_GUARD_MS = 60 * 60 * 1000;

export type InputsCheckResult = { checked: number; refreshing: number; flagged: number };

export async function checkOpenRunInputs(): Promise<InputsCheckResult> {
  const result: InputsCheckResult = { checked: 0, refreshing: 0, flagged: 0 };
  const runs = await prisma.payRun.findMany({
    where: { status: { in: ["DRAFT", "APPROVED"] }, runKind: { in: ["REGULAR", "OFF_CYCLE"] } },
    include: payRunInclude,
    orderBy: { createdAt: "asc" },
  });
  for (const run of runs) {
    try {
      if (await payRunBusyReason({ organizationId: run.organizationId, payRunId: run.id })) continue;
      const included = filterIncludedPayRunRows(run.payslips);
      if (included.length === 0) continue;
      result.checked += 1;
      const changes = await withPayslipOrganization(run.organizationId, async () => {
        const built = await buildRegularRunSnapshots({
          payRun: run,
          included,
          organizationName: await loadPayrollOrganizationName(run.organizationId),
        });
        // Someone not ready is a problem for the problem list, not a change.
        if (built.notReady.length > 0) return [];
        return describeRunChanges(built.snapshots);
      });
      if (changes.length === 0) continue;
      if (await sameChangeSeenRecently(run.organizationId, run.id, run.status === "DRAFT" ? "INPUTS_REFRESH" : "INPUTS_CHANGED", changes, run.updatedAt)) {
        continue;
      }
      if (run.status === "DRAFT") {
        await enqueuePayEngineJob({
          organizationId: run.organizationId,
          kind: "INPUTS_REFRESH",
          payRunIds: [run.id],
          payload: { payRunId: run.id, changes },
        });
        result.refreshing += 1;
      } else {
        await prisma.payEngineJob.create({
          data: {
            organizationId: run.organizationId,
            kind: "INPUTS_CHANGED",
            status: "DONE",
            payRunIds: [run.id],
            payload: { payRunId: run.id },
            result: { changes },
            finishedAt: new Date(),
          },
        });
        result.flagged += 1;
      }
    } catch (error) {
      console.error(`[pay-inputs] check of pay run ${run.runNumber} failed:`, error);
    }
  }
  return result;
}

/**
 * True when this exact change was already reported for the run: for an
 * approved run since it last changed, for a draft within the last hour (a
 * refresh that didn't stick must not loop).
 */
async function sameChangeSeenRecently(
  organizationId: string,
  payRunId: string,
  kind: "INPUTS_REFRESH" | "INPUTS_CHANGED",
  changes: string[],
  runUpdatedAt: Date,
): Promise<boolean> {
  const last = await prisma.payEngineJob.findFirst({
    where: { organizationId, kind, payRunIds: { has: payRunId } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, payload: true, result: true },
  });
  if (!last) return false;
  const lastChanges = changeList(kind === "INPUTS_CHANGED" ? last.result : last.payload);
  if (JSON.stringify(lastChanges) !== JSON.stringify(changes)) return false;
  if (kind === "INPUTS_CHANGED") return last.createdAt >= runUpdatedAt;
  const repeated = Date.now() - last.createdAt.getTime() < REPEAT_GUARD_MS;
  if (repeated) console.warn(`[pay-inputs] pay run ${payRunId}: same change found again after refreshing; not repeating for an hour.`);
  return repeated;
}

function changeList(value: unknown): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  const changes = (value as { changes?: unknown }).changes;
  return Array.isArray(changes) ? changes.map(String) : [];
}
