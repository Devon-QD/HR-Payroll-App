import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { completeOffboardingTask } from "@/src/modules/hr/services/employee-lifecycle-cases";

/**
 * Mark SCHEDULED settlements attached to a posted pay run as PAID.
 * Called from postPayRun after a successful post. Server-only helper: it is
 * kept out of the "use server" actions module so it can never be called from
 * a browser (it has no permission check of its own).
 * Also auto-completes open offboarding FINAL_PAY_CHECK tasks when gratuity is paid.
 */
export async function markGratuitySettlementsPaidForPayRun(
  payRunId: string,
  options?: { actorUserId?: string | null },
): Promise<{ updated: number }> {
  const now = new Date();

  const settlements = await prisma.employeeGratuitySettlement.findMany({
    where: {
      payRunId,
      status: "SCHEDULED",
    },
    select: {
      id: true,
      employeeId: true,
      contractId: true,
      netAmount: true,
      grossAmount: true,
      currency: true,
    },
  });

  if (settlements.length === 0) {
    return { updated: 0 };
  }

  const result = await prisma.employeeGratuitySettlement.updateMany({
    where: {
      id: { in: settlements.map((row) => row.id) },
      status: "SCHEDULED",
    },
    data: {
      status: "PAID",
      paidAt: now,
    },
  });

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId },
    select: { postedById: true, runNumber: true },
  });
  const actorUserId =
    options?.actorUserId ?? payRun?.postedById ?? null;

  for (const settlement of settlements) {
    const tasks = await prisma.employeeOffboardingTask.findMany({
      where: {
        code: "FINAL_PAY_CHECK",
        status: { in: ["PENDING", "IN_PROGRESS"] },
        case: {
          employeeId: settlement.employeeId,
          status: { in: ["OPEN", "CLEARED"] },
          // Still being worked out on the final pay page: that closes it.
          OR: [{ finalPay: null }, { finalPay: { status: "PAID" } }],
        },
      },
      select: { id: true },
    });

    for (const task of tasks) {
      await completeOffboardingTask({
        taskId: task.id,
        completedByUserId: actorUserId ?? null,
        relatedEntityType: "EmployeeGratuitySettlement",
        relatedEntityId: settlement.id,
        notes: `Auto-completed: gratuity settlement paid on pay run ${payRun?.runNumber ?? payRunId} (net ${settlement.netAmount.toString()} ${settlement.currency}).`,
      });
    }

    revalidatePath(`/people/employees/${settlement.employeeId}`);
  }

  if (result.count > 0) {
    revalidatePath("/payroll/gratuity");
    revalidatePath("/people/lifecycle");
  }

  return { updated: result.count };
}
