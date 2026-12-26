import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveActorOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  queueEmail,
  retryFailedEmail,
} from "@/src/modules/notifications/services/email-queue";
import { processEmailQueue } from "@/src/modules/notifications/services/process-email-queue";
import {
  buildPayslipSecureUrl,
  canReleasePayRunPayslips,
  canRetryPayslipEmailDelivery,
  type PayslipEmailDeliveryStatusValue,
} from "@/src/modules/payroll/lib/payslip-release";

export type RetryPayslipEmailDeliveryResult = {
  retried: number;
  queuedNew: number;
  unchanged: number;
  queue: {
    processed: number;
    sent: number;
    failed: number;
    skipped: number;
  };
};

type RetryPayslipRow = {
  id: string;
  status: string;
  releasedAt: Date | null;
  emailDeliveryStatus: PayslipEmailDeliveryStatusValue | null;
  employeeName: string;
  employee: {
    firstName: string;
    lastName: string;
    workEmail: string | null;
    personalEmail: string | null;
    user: { id: string; email: string } | null;
  };
};

function resolveRecipientEmail(slip: RetryPayslipRow): string | null {
  return (
    slip.employee.workEmail ??
    slip.employee.personalEmail ??
    slip.employee.user?.email ??
    null
  );
}

function employeeDisplayName(slip: RetryPayslipRow): string {
  return (
    `${slip.employee.firstName} ${slip.employee.lastName}`.trim() ||
    slip.employeeName
  );
}

/**
 * Re-queue failed / previously-skipped payslip emails via the real SMTP queue.
 * Never marks delivery as SENT — only the queue processor can do that.
 */
export async function retryPayRunPayslipEmailDeliveryCore(input: {
  payRunId: string;
  actorUserId: string;
  metadata: AuditRequestMetadata;
  payslipId?: string | null;
  baseUrl?: string | null;
  /** Drain the queue after re-queue (best-effort; still reports real outcomes). */
  processQueue?: boolean;
}): Promise<RetryPayslipEmailDeliveryResult> {
  const organizationId = await resolveActorOrganizationId({ actorUserId: input.actorUserId });
  const payRun = await prisma.payRun.findUnique({
    where: { id: input.payRunId, organizationId: organizationId ?? "" },
    include: {
      payrollPeriod: { select: { name: true } },
      payslips: {
        where: {
          status: "POSTED",
          releasedAt: { not: null },
          ...(input.payslipId ? { id: input.payslipId } : {}),
          emailDeliveryStatus: { in: ["FAILED", "SKIPPED"] },
        },
        include: {
          employee: {
            select: {
              firstName: true,
              lastName: true,
              workEmail: true,
              personalEmail: true,
              user: { select: { id: true, email: true } },
            },
          },
        },
      },
    },
  });

  if (!payRun || !canReleasePayRunPayslips(payRun.status)) {
    throw new Error(
      "Payslip email delivery can only be retried for posted pay runs.",
    );
  }

  let retried = 0;
  let queuedNew = 0;
  let unchanged = 0;

  for (const slip of payRun.payslips as RetryPayslipRow[]) {
    if (!canRetryPayslipEmailDelivery(slip)) {
      unchanged += 1;
      continue;
    }

    if (slip.emailDeliveryStatus === "FAILED") {
      const failed = await prisma.emailDelivery.findFirst({
        where: {
          relatedType: "Payslip",
          relatedId: slip.id,
          status: "FAILED",
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });

      if (failed) {
        const claimed = await retryFailedEmail(failed.id);
        if (claimed.count > 0) {
          await prisma.payslip.updateMany({
            where: {
              id: slip.id,
              emailDeliveryStatus: "FAILED",
            },
            data: { emailDeliveryStatus: "PENDING" },
          });
          retried += 1;
          continue;
        }
      }

      // No failed queue row (or already claimed) — re-queue a fresh secure link
      // if we still have an address, without inventing SENT.
      const email = resolveRecipientEmail(slip);
      if (!email) {
        unchanged += 1;
        continue;
      }

      const employeeName = employeeDisplayName(slip);
      const url = buildPayslipSecureUrl(slip.id, input.baseUrl);
      await queueEmail({
        organizationId: payRun.organizationId,
        templateKey: "payroll.payslip.released",
        moduleKey: "payroll",
        relatedType: "Payslip",
        relatedId: slip.id,
        recipientUserId: slip.employee.user?.id ?? null,
        recipientEmail: email,
        recipientName: employeeName,
        subject: `Payslip available: ${payRun.payrollPeriod.name}`,
        textBody: `Your payslip for ${payRun.payrollPeriod.name} is available: ${url}`,
        htmlBody: `<p>Your payslip for ${payRun.payrollPeriod.name} is available.</p><p><a href="${url}">View your payslip</a></p>`,
      });
      await prisma.payslip.update({
        where: { id: slip.id },
        data: { emailDeliveryStatus: "PENDING" },
      });
      queuedNew += 1;
      continue;
    }

    // SKIPPED — only proceed when an address is now available.
    const email = resolveRecipientEmail(slip);
    if (!email) {
      unchanged += 1;
      continue;
    }

    const employeeName = employeeDisplayName(slip);
    const url = buildPayslipSecureUrl(slip.id, input.baseUrl);
    await queueEmail({
      organizationId: payRun.organizationId,
      templateKey: "payroll.payslip.released",
      moduleKey: "payroll",
      relatedType: "Payslip",
      relatedId: slip.id,
      recipientUserId: slip.employee.user?.id ?? null,
      recipientEmail: email,
      recipientName: employeeName,
      subject: `Payslip available: ${payRun.payrollPeriod.name}`,
      textBody: `Your payslip for ${payRun.payrollPeriod.name} is available: ${url}`,
      htmlBody: `<p>Your payslip for ${payRun.payrollPeriod.name} is available.</p><p><a href="${url}">View your payslip</a></p>`,
    });
    await prisma.payslip.update({
      where: { id: slip.id },
      data: { emailDeliveryStatus: "PENDING" },
    });
    queuedNew += 1;
  }

  const queue =
    input.processQueue === false
      ? { processed: 0, sent: 0, failed: 0, skipped: 0 }
      : await processEmailQueue(
          Math.max(5, Math.min(50, retried + queuedNew + 5)),
        );

  if (retried + queuedNew > 0) {
    await prisma.auditEvent.create({
      data: {
        userId: input.actorUserId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "PayRun",
        entityId: payRun.id,
        description: `Retried payslip email delivery for ${payRun.runNumber} (retried ${retried}, newly queued ${queuedNew}; queue sent ${queue.sent}, failed ${queue.failed}).`,
        newValues: {
          retried,
          queuedNew,
          unchanged,
          queue,
          payslipId: input.payslipId ?? null,
        },
        ipAddress: input.metadata.ipAddress,
        userAgent: input.metadata.userAgent,
        clientHostName: input.metadata.clientHostName,
      },
    });
  }

  return { retried, queuedNew, unchanged, queue };
}
