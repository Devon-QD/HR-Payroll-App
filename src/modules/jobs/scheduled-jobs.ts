import { purgeExpiredRateLimits } from "@/src/modules/auth/services/auth-rate-limit";
import { notifyLeaveDocumentReminders } from "@/src/modules/hr/services/notify-leave-documents";
import { purgeStaleUserSessions } from "@/src/modules/auth/services/user-sessions";
import { withScheduledJobsLock } from "@/src/modules/jobs/scheduled-jobs-lock";
import { notifyAssetLoanOverdueReminders } from "@/src/modules/assets/services/notify-asset-loan-overdue";
import { notifyMaintenanceDue } from "@/src/modules/assets/services/notify-maintenance-due";
import { notifyRepairsOverdue } from "@/src/modules/assets/services/notify-repairs-overdue";
import { notifyStockLevels } from "@/src/modules/inventory/services/notify-stock-levels";
import { notifyAssetWarrantyExpiryReminders } from "@/src/modules/assets/services/notify-asset-warranty-expiry";
import { notifyBoardAssetReturns } from "@/src/modules/assets/services/notify-board-asset-returns";
import { archiveExpiredCorrespondenceRetention } from "@/src/modules/hr/services/archive-correspondence-retention";
import { notifyAppraisalDueReminders } from "@/src/modules/hr/services/notify-appraisal-events";
import { notifyAppraisalRoundReminders } from "@/src/modules/appraisals/services/appraisal-reminders";
import { expireEndedEmploymentContracts } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { commenceScheduledEmploymentContracts } from "@/src/modules/hr/services/commence-scheduled-employment-contracts";
import { prepareDutySignOffs } from "@/src/modules/hr/services/duty-sign-offs";
import { notifyDutySignOffs } from "@/src/modules/hr/services/notify-duty-sign-offs";
import { notifyExpiringDocuments } from "@/src/modules/hr/services/notify-expiring-documents";
import { notifyContractExpiryReminders } from "@/src/modules/hr/services/notify-contract-expiry";
import { notifyCorrespondenceAcknowledgementReminders } from "@/src/modules/hr/services/notify-correspondence-acknowledgement";
import { closeDueLogins } from "@/src/modules/hr/services/exit-access";
import { tellExitNews } from "@/src/modules/hr/services/exit-news";
import { reconcileOpenCases } from "@/src/modules/hr/services/lifecycle-tasks";
import { applyDueChangeSets } from "@/src/modules/governance/services/change-sets";
import { applyDueJobChanges } from "@/src/modules/hr/services/job-changes";
import { notifyProbationReviews } from "@/src/modules/hr/services/notify-probation-reviews";
import { notifyLifecycleTaskReminders } from "@/src/modules/hr/services/notify-lifecycle-task-reminders";
import { closeEndedProbationContracts } from "@/src/modules/hr/services/probation-decisions";
import { notifyProbationEndingReminders } from "@/src/modules/hr/services/notify-probation-ending";
import {
  notifyCarriedOverLeaveExpiryReminders,
  notifyLeaveNowOpenReminders,
  notifyVacationForfeitureReminders,
} from "@/src/modules/hr/services/notify-vacation-forfeiture";
import { postLeaveAccruals } from "@/src/modules/hr/services/post-leave-accruals";
import { isOperationHeld } from "@/src/modules/admin/services/operation-holds";
import { postLeaveCarryForwards } from "@/src/modules/hr/services/post-leave-carry-forward";
import { rollLeaveCycles } from "@/src/modules/hr/services/rolling-leave-cycles";
import {
  archiveExpiredStoredFileRetention,
  purgeArchivedStoredFileBinaries,
} from "@/src/modules/hr/services/stored-file-retention";
import {
  processEmailQueue,
  recoverStuckEmailDeliveries,
} from "@/src/modules/notifications/services/process-email-queue";
import { purgeArchivedPriorEmploymentYtd } from "@/src/modules/payroll/services/purge-archived-prior-employment-ytd";
import { notifyGratuityEndingReminders } from "@/src/modules/payroll/services/notify-gratuity-ending";
import { postMonthlyGratuityAccruals } from "@/src/modules/payroll/services/gratuity-accruals";
import { rerouteAwayApprovers } from "@/src/modules/workflow/services/reroute-away-approvers";
import { runWorkflowReminders } from "@/src/modules/workflow/services/run-workflow-reminders";
import { runScheduledPolicyVersions } from "@/src/modules/approvals/services/policy-versions";
import { runGovernanceUpkeep } from "@/src/modules/governance/services/upkeep";
import { runAnnouncementJobs } from "@/src/modules/communication/announcements/services/announcement-service";
import { sendInboxDigests } from "@/src/modules/communication/inbox/services/send-inbox-digest";
import { purgeExpiredMessages } from "@/src/modules/communication/messages/services/messages-service";
import { autoCloseResolvedTickets } from "@/src/modules/communication/helpdesk/services/help-desk-service";
import { takeMonthlyAssetSnapshots } from "@/src/modules/assets/services/asset-count-snapshot";
import { checkInventoryLedger } from "@/src/modules/inventory/services/check-ledger";
import { runSystemHealthCheck } from "@/src/modules/admin/services/system-health";
import { lapseExpiredReservations } from "@/src/modules/registry/services/registry-lifecycle-service";
import { notifyDueActions, notifyEndingReservations, notifyRepliesDue } from "@/src/modules/registry/services/registry-notifications";

export type ScheduledJobResult = {
  job: string;
  ok: boolean;
  detail?: unknown;
  error?: string;
};

type ScheduledJob = {
  name: string;
  run: () => Promise<unknown>;
};

const jobs: ScheduledJob[] = [
  {
    name: "process-email-queue",
    run: async () => {
      const recovered = await recoverStuckEmailDeliveries();
      const result = await processEmailQueue(50);
      return { recovered, ...result };
    },
  },
  {
    name: "correspondence-ack-reminders",
    run: () => notifyCorrespondenceAcknowledgementReminders(),
  },
  {
    name: "registry-lapse-reservations",
    run: async () => ({ lapsed: await lapseExpiredReservations() }),
  },
  {
    name: "registry-reservation-reminders",
    run: () => notifyEndingReservations(),
  },
  {
    name: "registry-action-reminders",
    run: () => notifyDueActions(),
  },
  {
    name: "registry-reply-reminders",
    run: () => notifyRepliesDue(),
  },
  {
    // "Do not continue" decisions: closes the contract after the last working
    // day. Before expiry, so it closes as terminated rather than expired.
    name: "close-ended-probation-contracts",
    run: () => closeEndedProbationContracts(),
  },
  {
    name: "expire-ended-employment-contracts",
    run: () => expireEndedEmploymentContracts(),
  },
  {
    name: "commence-scheduled-employment-contracts",
    run: () => commenceScheduledEmploymentContracts(),
  },
  {
    // Back from leave, or on a new contract: after contracts commence, so a
    // contract that starts today is included.
    name: "assumption-of-duty",
    run: async () => ({ ...(await prepareDutySignOffs()), ...(await notifyDutySignOffs()) }),
  },
  {
    name: "contract-expiry-reminders",
    run: () => notifyContractExpiryReminders(),
  },
  {
    // Licences, permits, certificates and training about to run out, or run out.
    name: "document-expiry-reminders",
    run: () => notifyExpiringDocuments(),
  },
  {
    name: "gratuity-ending-reminders",
    run: () => notifyGratuityEndingReminders(),
  },
  {
    name: "gratuity-monthly-accruals",
    run: () => postMonthlyGratuityAccruals(),
  },
  {
    name: "probation-ending-reminders",
    run: () => notifyProbationEndingReminders(),
  },
  {
    name: "appraisal-due-reminders",
    run: () => notifyAppraisalDueReminders(),
  },
  {
    // Round appraisals: 7, 3 and 1 days before each step is due, and overdue.
    name: "appraisal-round-reminders",
    run: () => notifyAppraisalRoundReminders(),
  },
  {
    name: "vacation-forfeiture-reminders",
    run: () => notifyVacationForfeitureReminders(),
  },
  {
    // Carried-over leave reaching its take-by date: must be taken or lost.
    name: "carried-over-leave-reminders",
    run: () => notifyCarriedOverLeaveExpiryReminders(),
  },
  {
    // Missing leave documents: reminders until the due date, then overdue (once).
    name: "leave-document-reminders",
    run: () => notifyLeaveDocumentReminders(),
  },
  {
    // A waiting period ended today: the person can now apply (once).
    name: "leave-now-open-reminders",
    run: () => notifyLeaveNowOpenReminders(),
  },
  {
    // Opens each new leave year (permanent staff; calendar / anniversary
    // leave years). Before accruals and carry-forward, so the year that just
    // ended has a successor to carry into.
    name: "leave-year-cycles",
    run: () => rollLeaveCycles(),
  },
  {
    name: "leave-accruals",
    run: () => postLeaveAccruals(),
  },
  {
    name: "leave-carry-forward",
    run: () => postLeaveCarryForwards(),
  },
  {
    // Governance engine: scheduled workflow versions, requests whose officer
    // changed, signing cover for upcoming leave, reminders, unsent messages.
    name: "governance-upkeep",
    run: () => runGovernanceUpkeep(),
  },
  {
    // Waiting leave steps whose approver has since gone away move to the
    // alternate, else the next person up (engine-routed requests only).
    name: "workflow-away-cover",
    run: () => rerouteAwayApprovers(),
  },
  {
    // First run each month: record asset counts (baseline for the tiles' trend).
    name: "assets-monthly-snapshot",
    run: () => takeMonthlyAssetSnapshots(),
  },
  {
    // Inventory balances must equal the sum of the stock ledger. Reports a
    // difference; never changes stock by itself.
    name: "inventory-ledger-check",
    run: () => checkInventoryLedger(),
  },
  {
    // Off unless an organisation enables it (workflow.engine setting).
    name: "workflow-reminders-escalation",
    run: () => runWorkflowReminders(),
  },
  {
    // Approval policy versions scheduled for a date take over on that date.
    name: "approval-policy-activation",
    run: () => runScheduledPolicyVersions(),
  },
  {
    // Scheduled publication, then day-3 / day-1 acknowledgement reminders.
    name: "announcements-publish-and-remind",
    run: () => runAnnouncementJobs(),
  },
  {
    // Off unless the organisation enables it (notifications.digest) and the
    // person opts in.
    name: "inbox-daily-digest",
    run: () => sendInboxDigests(),
  },
  {
    // Default keep: does nothing unless an administrator set a retention
    // period for direct messages (messages.enabled setting).
    name: "messages-retention",
    run: () => purgeExpiredMessages(),
  },
  {
    // Resolved help-desk requests close after the organisation's auto-close days.
    name: "helpdesk-auto-close",
    run: () => autoCloseResolvedTickets(),
  },
  {
    // Agreed reporting-line changes whose day has come. Before job changes,
    // which look at the lines in force.
    name: "apply-reporting-changes",
    run: () => applyDueChangeSets(),
  },
  {
    // Approved transfers, promotions and extra positions whose day has come.
    // After contracts commence, which can move someone too.
    name: "apply-job-changes",
    run: () => applyDueJobChanges(),
  },
  {
    name: "probation-review-reminders",
    run: () => notifyProbationReviews(),
  },
  {
    // Never waits for equipment, pay or any other part of an exit.
    name: "close-due-logins",
    run: () => closeDueLogins(),
  },
  {
    // Settles tasks whose module now reports them done, and reopens exit
    // tasks that are needed again. Before reminders, so nobody is chased for
    // something already done.
    name: "lifecycle-settle-tasks",
    run: () => reconcileOpenCases(),
  },
  {
    name: "exit-news",
    run: () => tellExitNews(),
  },
  {
    name: "lifecycle-task-reminders",
    run: () => notifyLifecycleTaskReminders(),
  },
  {
    name: "asset-loan-overdue-reminders",
    run: () => notifyAssetLoanOverdueReminders(),
  },
  {
    name: "asset-warranty-expiry-reminders",
    run: () => notifyAssetWarrantyExpiryReminders(),
  },
  {
    // Stock at its reorder point, critical or out: tell whoever restocks.
    name: "inventory-stock-level-alerts",
    run: () => notifyStockLevels(),
  },
  {
    // Asset maintenance due within a week, then overdue: tell asset managers.
    name: "asset-maintenance-reminders",
    run: () => notifyMaintenanceDue(),
  },
  {
    // Not back from repair by the day it was due: tell asset managers.
    name: "asset-repair-overdue-alerts",
    run: () => notifyRepairsOverdue(),
  },
  {
    // Board members holding assets when their term ends or they leave:
    // alert the Asset Officer (runs after contract expiry above).
    name: "board-asset-return-alerts",
    run: () => notifyBoardAssetReturns(),
  },
  {
    name: "correspondence-retention-archive",
    run: () => archiveExpiredCorrespondenceRetention(),
  },
  {
    name: "stored-file-retention-archive",
    run: () => archiveExpiredStoredFileRetention(),
  },
  {
    name: "stored-file-binary-purge",
    run: () => purgeArchivedStoredFileBinaries({ olderThanDays: 30 }),
  },
  {
    name: "prior-employment-archive-purge",
    run: () => purgeArchivedPriorEmploymentYtd(),
  },
  {
    name: "auth-housekeeping",
    run: async () => ({
      sessions: await purgeStaleUserSessions(),
      rateLimits: await purgeExpiredRateLimits(),
    }),
  },
];

/**
 * Runs one pass of every scheduled job. Each job is isolated in its own
 * try/catch so a single failure never prevents the remaining jobs from
 * running. Used by `npm run jobs:run` and by the in-app interval scheduler
 * (see instrumentation.ts).
 */
export async function runScheduledJobsOnce(): Promise<ScheduledJobResult[]> {
  const results: ScheduledJobResult[] = [];

  for (const job of jobs) {
    const startedAt = Date.now();

    try {
      const detail = await job.run();
      results.push({ job: job.name, ok: true, detail });
      console.log(
        `[jobs] ${job.name} completed in ${Date.now() - startedAt}ms:`,
        JSON.stringify(detail),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ job: job.name, ok: false, error: message });
      console.error(`[jobs] ${job.name} failed:`, error);
    }
  }

  // Last: record health (scanner, disk, failed jobs above, downtime gap)
  // and alert administrators about changes.
  try {
    const detail = await runSystemHealthCheck({
      failedJobs: results.filter((result) => !result.ok).map((result) => result.job),
    });
    results.push({ job: "system-health", ok: true, detail });
    console.log("[jobs] system-health:", JSON.stringify(detail));
  } catch (error) {
    results.push({ job: "system-health", ok: false, error: error instanceof Error ? error.message : String(error) });
    console.error("[jobs] system-health failed:", error);
  }

  return results;
}

/**
 * Runs one pass unless another process (another app instance, or cron) is
 * already running one. Returns null when skipped.
 */
export async function runScheduledJobsExclusive(): Promise<
  ScheduledJobResult[] | null
> {
  // After a restore the server pauses jobs until an administrator resumes
  // them in Settings → Backups.
  if (await isOperationHeld("JOBS")) {
    console.log("[jobs] Skipped: background jobs are paused after a restore (Settings → Backups).");
    return null;
  }

  const outcome = await withScheduledJobsLock(() => runScheduledJobsOnce());

  if (!outcome.ran) {
    console.log("[jobs] Skipped: another process is already running scheduled jobs.");
    return null;
  }

  return outcome.value;
}

const JOB_INTERVAL_MS = 15 * 60 * 1000;

// Survives module reloads (dev HMR) so the interval is never registered twice
// within a single server process.
const globalScope = globalThis as typeof globalThis & {
  __qnxusJobSchedulerStarted?: boolean;
};

/**
 * Starts the in-process interval scheduler. Called once per server start from
 * instrumentation.ts when ENABLE_BACKGROUND_JOBS=true. Deployments that run
 * jobs externally (cron calling `npm run jobs:run`) leave the flag unset.
 */
export function startBackgroundJobScheduler(): void {
  if (globalScope.__qnxusJobSchedulerStarted) {
    return;
  }

  globalScope.__qnxusJobSchedulerStarted = true;

  let running = false;

  const tick = async () => {
    if (running) {
      // Previous pass still in flight — skip instead of overlapping.
      return;
    }

    running = true;

    try {
      await runScheduledJobsExclusive();
    } catch (error) {
      console.error("[jobs] Scheduled job pass failed:", error);
    } finally {
      running = false;
    }
  };

  const interval = setInterval(() => {
    void tick();
  }, JOB_INTERVAL_MS);

  // Never keep the process alive just for the scheduler.
  interval.unref?.();

  console.log(
    `[jobs] Background job scheduler started (every ${JOB_INTERVAL_MS / 60000} minutes).`,
  );
}
