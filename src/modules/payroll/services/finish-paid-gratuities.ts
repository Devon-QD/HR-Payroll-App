import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { completeOffboardingTask } from "@/src/modules/hr/services/employee-lifecycle-cases";

/** After a run is posted: closes the final pay check of everybody whose gratuity it paid. Server-only: it has no permission check of its own. */
export async function finishPaidGratuitiesForPayRun(payRunId: string, actorUserId: string | null): Promise<void> {
  const settlements = await prisma.employeeGratuitySettlement.findMany({
    where: { payRunId, status: "PAID" },
    select: { id: true, employeeId: true, netAmount: true, currency: true, payRun: { select: { runNumber: true } } },
  });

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
        completedByUserId: actorUserId,
        relatedEntityType: "EmployeeGratuitySettlement",
        relatedEntityId: settlement.id,
        notes: `Auto-completed: gratuity settlement paid on pay run ${settlement.payRun?.runNumber ?? payRunId} (net ${settlement.netAmount.toString()} ${settlement.currency}).`,
      });
    }

    revalidatePath(`/people/employees/${settlement.employeeId}`);
  }

  // Also after a gratuity went back to approved, so the list is never stale.
  revalidatePath("/payroll/gratuity");
  if (settlements.length > 0) revalidatePath("/people/lifecycle");
}
