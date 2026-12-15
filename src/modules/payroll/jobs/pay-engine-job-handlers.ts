/**
 * Pay engine step 2: what each background pay job does. Loaded by the
 * runner (pay-engine-jobs.ts) when a job is claimed.
 */
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { withPayslipOrganization } from "@/src/modules/payroll/data/get-payslip-appearance";
import type { PayEngineJobHandler } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import type { PayEngineJobKind } from "@/src/modules/payroll/lib/pay-engine-job-status";
import { notifyPayRunPosted } from "@/src/modules/payroll/services/notify-payroll-events";
import { runRateChangeRecalc } from "@/src/modules/payroll/services/recalculate-after-tax-change";

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Open pay runs after an organisation-wide rate or tax change. */
const rateChangeRecalc: PayEngineJobHandler = async (job, context) => {
  const payload = record(job.payload);
  const earlier = record(job.result);
  const refreshed = new Set<string>(Array.isArray(earlier.refreshedEmployeeIds) ? earlier.refreshedEmployeeIds.map(String) : []);
  const result = await withPayslipOrganization(job.organizationId, () =>
    runRateChangeRecalc(
      {
        organizationId: job.organizationId,
        taxYear: Number(payload.taxYear),
        actorUserId: text(payload.actorUserId),
        reason: text(payload.reason),
        effectiveFrom: new Date(text(payload.effectiveFrom)),
        skipProjectionRefresh: payload.skipProjectionRefresh === true,
        metadata: record(payload.metadata) as AuditRequestMetadata,
      },
      (done, total, label) => context.progress(done, total, label),
      {
        refreshedEmployeeIds: refreshed,
        onRefreshed: async (employeeId) => {
          refreshed.add(employeeId);
          await context.saveResult({ refreshedEmployeeIds: [...refreshed] });
        },
      },
    ),
  );
  return {
    draftRunsRecalculated: result.draftRunsRecalculated,
    draftRunsFailed: result.draftRunsFailed,
    approvalsCleared: result.approvalsCleared,
    projectionsRefreshed: result.projectionsRefreshed,
    payRunIds: result.payRunIds,
    failedPayRunIds: result.failedPayRunIds,
  };
};

/**
 * After posting: send the posted notices. Recorded when done, so a retry
 * never sends them twice. (Gratuity settlements are still marked paid by
 * the post itself, before it answers.)
 */
const postFollowUps: PayEngineJobHandler = async (job, context) => {
  const payload = record(job.payload);
  if (record(job.result).notified !== true) {
    await notifyPayRunPosted({
      organizationId: job.organizationId,
      payRunId: text(payload.payRunId),
      runNumber: text(payload.runNumber),
      periodName: text(payload.periodName),
      actorUserId: text(payload.actorUserId),
      createdById: textOrNull(payload.createdById),
      approvedById: textOrNull(payload.approvedById),
    });
    await context.saveResult({ notified: true });
  }
  return {};
};

export const payEngineJobHandlers: Record<PayEngineJobKind, PayEngineJobHandler> = {
  RATE_CHANGE_RECALC: rateChangeRecalc,
  POST_FOLLOW_UPS: postFollowUps,
};
