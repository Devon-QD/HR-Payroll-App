import { prisma } from "@/lib/prisma";
import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import { DEFAULT_PAYROLL_APPROVER, editableProcess, mayApproveAsChecker, type PayrollConfig } from "@/src/modules/approvals/lib/editable-policies";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";

/**
 * Who prepared a pay run: whoever created it, recalculated it ("Calculate
 * all"; the recalculation that approval itself runs is labelled separately),
 * or added or removed a line on it.
 */
export async function payRunPreparers(payRun: { id: string; createdById: string | null }): Promise<string[]> {
  const events = await prisma.auditEvent.findMany({
    where: {
      moduleKey: "payroll",
      OR: [
        { entityType: "PayRun", entityId: payRun.id, description: { startsWith: "Recalculated draft pay run" } },
        { entityType: "PayrollLineItem", newValues: { path: ["payRunId"], equals: payRun.id } },
        { entityType: "PayrollLineItem", oldValues: { path: ["payRunId"], equals: payRun.id } },
      ],
    },
    select: { userId: true },
  });
  return [...new Set([payRun.createdById, ...events.map((e) => e.userId)].filter((id): id is string => Boolean(id)))];
}

/**
 * The configured approval route for a pay run or a salary payment file:
 * the approver must match it (the built-in approve permission, another
 * permission, or the holder of a named position) and, with maker-checker on,
 * must not be someone who prepared it.
 */
export async function checkPayrollApprover(input: {
  organizationId: string;
  processKey: "payroll:run" | "payroll:payment_batch" | "payroll:td4";
  actor: { userId: string; employeeId: string | null; permissions: readonly string[] };
  preparerUserIds: readonly (string | null)[];
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const process = editableProcess(input.processKey)!;
  const config = (await readLiveConfig(input.organizationId, process)) as PayrollConfig;
  const step = config.approver;
  const thing = input.processKey === "payroll:run" ? "pay run" : input.processKey === "payroll:td4" ? "TD4 certificate" : "payment file";

  if (step.assigneeKind === "CAPABILITY") {
    const code = step.capabilityCode ?? DEFAULT_PAYROLL_APPROVER[input.processKey]!;
    const allowed =
      code === DEFAULT_PAYROLL_APPROVER[input.processKey]
        ? canApprovePayroll([...input.actor.permissions], code as Parameters<typeof canApprovePayroll>[1])
        : input.actor.permissions.includes(code);
    if (!allowed) return { ok: false, message: `This ${thing} is approved by people with ${code} (Settings → Approval policies).` };
  } else {
    const assignment = input.actor.employeeId
      ? await prisma.employeeAssignment.findFirst({
          where: { employeeId: input.actor.employeeId, isCurrent: true, positionId: step.positionId ?? "-" },
          select: { id: true },
        })
      : null;
    if (!assignment) {
      const position = step.positionId
        ? await prisma.position.findUnique({ where: { id: step.positionId }, select: { title: true } })
        : null;
      return { ok: false, message: `This ${thing} is approved by the ${position?.title ?? "named position"} (Settings → Approval policies).` };
    }
  }

  if (!mayApproveAsChecker({ actorUserId: input.actor.userId, preparerUserIds: input.preparerUserIds, separateFromPreparer: config.separateFromPreparer })) {
    return {
      ok: false,
      message: `You prepared this ${thing}, so someone else must approve it (maker-checker, Settings → Approval policies).`,
    };
  }
  return { ok: true };
}
