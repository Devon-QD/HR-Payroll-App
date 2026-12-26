import { prisma } from "@/lib/prisma";
import { canApprovePayroll, PAYROLL_PREPARER_ONLY_MARKER } from "@/src/modules/auth/lib/capability-check";
import { DEFAULT_PAYROLL_APPROVER, editableProcess, mayApproveAsChecker, type PayrollConfig } from "@/src/modules/approvals/lib/editable-policies";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { findUsersWithPermission, type PermissionUser } from "@/src/modules/hr/data/find-users-with-permission";

type PayrollProcessKey = "payroll:run" | "payroll:payment_batch" | "payroll:td4";
type Actor = { userId: string; employeeId: string | null; permissions: readonly string[] };

/**
 * Who prepared a pay run: whoever created it, calculated it ("Calculate
 * all"; the recalculation that approval itself runs does not count), or
 * added or removed a line on it — expense lines included.
 *
 * Audit rows written since the Pay engine (v0.130.0) carry
 * `newValues.preparedPayRunId`; older rows are still recognised by their
 * description and line payRunId, so history keeps counting.
 */
export async function payRunPreparers(payRun: { id: string; createdById: string | null }): Promise<string[]> {
  const events = await prisma.auditEvent.findMany({
    where: {
      moduleKey: "payroll",
      OR: [
        { newValues: { path: ["preparedPayRunId"], equals: payRun.id } },
        { entityType: "PayRun", entityId: payRun.id, description: { startsWith: "Recalculated draft pay run" } },
        { entityType: "PayrollLineItem", newValues: { path: ["payRunId"], equals: payRun.id } },
        { entityType: "PayrollLineItem", oldValues: { path: ["payRunId"], equals: payRun.id } },
      ],
    },
    select: { userId: true },
  });
  return [...new Set([payRun.createdById, ...events.map((e) => e.userId)].filter((id): id is string => Boolean(id)))];
}

async function liveConfig(organizationId: string, processKey: PayrollProcessKey): Promise<PayrollConfig> {
  return (await readLiveConfig(organizationId, editableProcess(processKey)!)) as PayrollConfig;
}

/**
 * The one two-person rule for payroll: the Approval policy's "someone other
 * than the preparer approves" switch (on by default). When on, the approver
 * of a pay run also may not post it.
 */
export async function payrollTwoPersonRule(organizationId: string, processKey: PayrollProcessKey = "payroll:run"): Promise<boolean> {
  return (await liveConfig(organizationId, processKey)).separateFromPreparer;
}

function thingName(processKey: PayrollProcessKey): string {
  return processKey === "payroll:run" ? "pay run" : processKey === "payroll:td4" ? "TD4 certificate" : "payment file";
}

async function routeCheck(
  config: PayrollConfig,
  processKey: PayrollProcessKey,
  actor: Actor,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const step = config.approver;
  const thing = thingName(processKey);
  if (step.assigneeKind === "CAPABILITY") {
    const code = step.capabilityCode ?? DEFAULT_PAYROLL_APPROVER[processKey]!;
    const allowed =
      code === DEFAULT_PAYROLL_APPROVER[processKey]
        ? canApprovePayroll([...actor.permissions], code as Parameters<typeof canApprovePayroll>[1])
        : actor.permissions.includes(code);
    return allowed ? { ok: true } : { ok: false, message: `This ${thing} is approved by people with ${code} (Settings → Approval routes).` };
  }
  const assignment = actor.employeeId
    ? await prisma.employeeAssignment.findFirst({
        where: { employeeId: actor.employeeId, isCurrent: true, positionId: step.positionId ?? "-" },
        select: { id: true },
      })
    : null;
  if (assignment) return { ok: true };
  const position = step.positionId
    ? await prisma.position.findUnique({ where: { id: step.positionId }, select: { title: true } })
    : null;
  return { ok: false, message: `This ${thing} is approved by the ${position?.title ?? "named position"} (Settings → Approval routes).` };
}

/** Whether this person is on the configured approval route (permission or position). */
export async function isOnPayrollApproverRoute(input: { organizationId: string; processKey: PayrollProcessKey; actor: Actor }): Promise<boolean> {
  return (await routeCheck(await liveConfig(input.organizationId, input.processKey), input.processKey, input.actor)).ok;
}

/**
 * Everyone who could approve this pay run now: on the configured route, and
 * not one of its preparers while the two-person rule is on. The page names
 * them and the notices go to them.
 */
export async function payRunApprovers(input: {
  organizationId: string;
  preparerUserIds: readonly string[];
}): Promise<PermissionUser[]> {
  const config = await liveConfig(input.organizationId, "payroll:run");
  const onRoute = await usersOnRoute(input.organizationId, config);
  return onRoute.filter((user) =>
    mayApproveAsChecker({ actorUserId: user.id, preparerUserIds: input.preparerUserIds, separateFromPreparer: config.separateFromPreparer }),
  );
}

/** The same people routeCheck lets through, found the other way round. */
async function usersOnRoute(organizationId: string, config: PayrollConfig): Promise<PermissionUser[]> {
  const step = config.approver;
  if (step.assigneeKind !== "CAPABILITY") {
    if (!step.positionId) return [];
    return prisma.user.findMany({
      where: { organizationId, isActive: true, employee: { assignments: { some: { isCurrent: true, positionId: step.positionId } } } },
      select: { id: true, email: true, firstName: true, lastName: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });
  }
  const builtIn = DEFAULT_PAYROLL_APPROVER["payroll:run"]!;
  const code = step.capabilityCode ?? builtIn;
  if (code !== builtIn) return findUsersWithPermission(organizationId, code);
  // Mirrors canApprovePayroll: the approve permission, or managing payroll without the prepare-only mark.
  const [approve, manage, prepareOnly] = await Promise.all([
    findUsersWithPermission(organizationId, code),
    findUsersWithPermission(organizationId, "payroll.manage"),
    findUsersWithPermission(organizationId, PAYROLL_PREPARER_ONLY_MARKER),
  ]);
  const marked = new Set(prepareOnly.map((user) => user.id));
  const all = [...approve, ...manage.filter((user) => !marked.has(user.id))];
  return [...new Map(all.map((user) => [user.id, user])).values()];
}

/**
 * The configured approval route for a pay run, a salary payment file or a
 * TD4: the approver must match it (the built-in approve permission, another
 * permission, or the holder of a named position) and, with the two-person
 * rule on, must not be someone who prepared it.
 */
export async function checkPayrollApprover(input: {
  organizationId: string;
  processKey: PayrollProcessKey;
  actor: Actor;
  preparerUserIds: readonly (string | null)[];
}): Promise<{ ok: true; twoPerson: boolean } | { ok: false; message: string }> {
  const config = await liveConfig(input.organizationId, input.processKey);
  const route = await routeCheck(config, input.processKey, input.actor);
  if (!route.ok) return route;
  if (!mayApproveAsChecker({ actorUserId: input.actor.userId, preparerUserIds: input.preparerUserIds, separateFromPreparer: config.separateFromPreparer })) {
    return {
      ok: false,
      message: `You prepared this ${thingName(input.processKey)}, so someone else must approve it (two-person rule, Settings → Approval routes).`,
    };
  }
  return { ok: true, twoPerson: config.separateFromPreparer };
}
