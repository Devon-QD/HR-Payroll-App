import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveActorOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { queueEmail } from "@/src/modules/notifications/services/email-queue";
import { isEmailSetUp } from "@/src/modules/notifications/services/smtp-config";
import {
  buildPayslipSecureUrl,
  canReleasePayRunPayslips,
  isPayslipEligibleForRelease,
} from "@/src/modules/payroll/lib/payslip-release";
import { notifyPayslipsReleased } from "@/src/modules/payroll/services/notify-payroll-events";

export type ReleasePayRunPayslipsResult = {
  released: number;
  queued: number;
  skipped: number;
  alreadyReleased: number;
};

type ReleasePayslipRow = {
  id: string;
  status: string;
  releasedAt: Date | null;
  employeeName: string;
  employee: {
    firstName: string;
    lastName: string;
    workEmail: string | null;
    personalEmail: string | null;
    user: { id: string; email: string } | null;
  };
};

function resolveRecipientEmail(slip: ReleasePayslipRow): string | null {
  return (
    slip.employee.workEmail ??
    slip.employee.personalEmail ??
    slip.employee.user?.email ??
    null
  );
}

function employeeDisplayName(slip: ReleasePayslipRow): string {
  return (
    `${slip.employee.firstName} ${slip.employee.lastName}`.trim() ||
    slip.employeeName
  );
}

/**
 * Mark posted payslips released for self-service and queue secure-link emails.
 */
export async function releasePayRunPayslipsCore(input: {
  payRunId: string;
  actorUserId: string;
  metadata: AuditRequestMetadata;
  baseUrl?: string | null;
}): Promise<ReleasePayRunPayslipsResult> {
  const organizationId = await resolveActorOrganizationId({ actorUserId: input.actorUserId });
  const payRun = await prisma.payRun.findUnique({
    where: { id: input.payRunId, organizationId: organizationId ?? "" },
    include: {
      payrollPeriod: { select: { name: true } },
      payslips: {
        where: { status: "POSTED" },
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
    throw new Error("Post this pay run first, then release the payslips.");
  }

  const eligible = payRun.payslips.filter((slip) =>
    isPayslipEligibleForRelease(slip),
  );
  let alreadyReleased = payRun.payslips.length - eligible.length;

  if (eligible.length === 0) {
    return {
      released: 0,
      queued: 0,
      skipped: 0,
      alreadyReleased,
    };
  }

  // No email server: open the payslips without lining up emails that can't go,
  // and that would all go out late the day one is set up.
  const emailOn = await isEmailSetUp(payRun.organizationId);
  const releasedAt = new Date();
  let queued = 0;
  let skipped = 0;
  const released: ReleasePayslipRow[] = [];

  for (const slip of eligible) {
    const email = emailOn ? resolveRecipientEmail(slip) : null;
    const deliveryStatus = email ? "PENDING" : "SKIPPED";

    // Only the request that flips releasedAt queues the email, so a double
    // click or two officers releasing together never sends twice.
    const claimed = await prisma.payslip.updateMany({
      where: { id: slip.id, status: "POSTED", releasedAt: null },
      data: {
        releasedAt,
        releasedById: input.actorUserId,
        emailDeliveryStatus: deliveryStatus,
      },
    });

    if (claimed.count === 0) {
      alreadyReleased += 1;
      continue;
    }
    released.push(slip);

    if (!email) {
      skipped += 1;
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
    queued += 1;
  }

  if (released.length === 0) {
    return { released: 0, queued: 0, skipped: 0, alreadyReleased };
  }

  await prisma.auditEvent.create({
    data: {
      userId: input.actorUserId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "PayRun",
      entityId: payRun.id,
      description: `Released ${released.length} payslip${released.length === 1 ? "" : "s"} for ${payRun.runNumber} (${queued} emailed, ${skipped} skipped).`,
      newValues: {
        released: released.length,
        queued,
        skipped,
        alreadyReleased,
      },
      ipAddress: input.metadata.ipAddress,
      userAgent: input.metadata.userAgent,
      clientHostName: input.metadata.clientHostName,
    },
  });

  await notifyPayslipsReleased({
    payRunId: payRun.id,
    runNumber: payRun.runNumber,
    periodName: payRun.payrollPeriod.name,
    employees: released.map((slip) => ({
      userId: slip.employee.user?.id ?? null,
      email: slip.employee.user?.email ?? slip.employee.workEmail,
      firstName: slip.employee.firstName,
      lastName: slip.employee.lastName,
    })),
  });

  return {
    released: released.length,
    queued,
    skipped,
    alreadyReleased,
  };
}
