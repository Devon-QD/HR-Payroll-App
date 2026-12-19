"use server";

import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import { isLeaveOnBehalfTargetAllowed } from "@/src/modules/hr/lib/leave-request-mode";
import { checkPlanDraft, MAX_PLAN_DRAFTS, type LeavePlanDraft } from "@/src/modules/hr/lib/leave-plan-drafts";

type Result = { ok: true; draft: LeavePlanDraft } | { ok: false; message: string };

const iso = (value: Date) => value.toISOString().slice(0, 10);

/** May the viewer plan for this person? The same rule as loadLeavePlan. */
async function mayPlanFor(employeeId: string): Promise<{ ok: true; self: boolean } | { ok: false; message: string }> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { ok: false, message: "Sign in again to continue." };
  if (employeeId === capabilities.employeeId) {
    return capabilities.can("leave.request")
      ? { ok: true, self: true }
      : { ok: false, message: "Your account can't request leave for yourself." };
  }
  const scope = await getLeaveOnBehalfScope(capabilities);
  return isLeaveOnBehalfTargetAllowed(scope, employeeId)
    ? { ok: true, self: false }
    : { ok: false, message: "You can plan leave only for people you may request leave for." };
}

const draftSelect = {
  id: true,
  employeeId: true,
  leaveBalanceId: true,
  startDate: true,
  endDate: true,
  reason: true,
  updatedAt: true,
  employee: { select: { firstName: true, lastName: true, preferredName: true } },
} as const;

function toDraft(
  row: {
    id: string;
    employeeId: string;
    leaveBalanceId: string | null;
    startDate: Date;
    endDate: Date;
    reason: string | null;
    updatedAt: Date;
    employee: { firstName: string; lastName: string; preferredName: string | null };
  },
  viewerEmployeeId: string | null,
): LeavePlanDraft {
  return {
    id: row.id,
    employeeId: row.employeeId,
    forSelf: row.employeeId === viewerEmployeeId,
    employeeName: `${row.employee.preferredName || row.employee.firstName} ${row.employee.lastName}`,
    leaveBalanceId: row.leaveBalanceId,
    startDate: iso(row.startDate),
    endDate: iso(row.endDate),
    reason: row.reason,
    savedAt: row.updatedAt.toISOString(),
  };
}

/** Plans you saved and have not sent, soonest first. Yours only. */
export async function listLeavePlanDrafts(): Promise<LeavePlanDraft[]> {
  const user = await requireCurrentUser();
  const rows = await prisma.leavePlanDraft.findMany({
    where: { organizationId: user.organizationId, createdByUserId: user.id },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    take: MAX_PLAN_DRAFTS,
    select: draftSelect,
  });
  return rows.map((row) => toDraft(row, user.employeeId ?? null));
}

/**
 * Save the plan on screen, or update the one you opened. A draft is a note
 * of dates: it reserves nothing, asks no one and counts nowhere.
 */
export async function saveLeavePlanDraft(input: {
  draftId?: string | null;
  employeeId: string;
  leaveBalanceId: string | null;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<Result> {
  const user = await requireCurrentUser();
  const problem = checkPlanDraft(input);
  if (problem) return { ok: false, message: problem };
  const allowed = await mayPlanFor(input.employeeId);
  if (!allowed.ok) return allowed;

  const employee = await prisma.employee.count({ where: { id: input.employeeId, organizationId: user.organizationId } });
  if (!employee) return { ok: false, message: "We couldn't find this person. Their record may have been deleted — refresh the page." };

  const data = {
    employeeId: input.employeeId,
    leaveBalanceId: input.leaveBalanceId || null,
    startDate: new Date(`${input.startDate}T00:00:00.000Z`),
    endDate: new Date(`${input.endDate}T00:00:00.000Z`),
    reason: input.reason.trim().slice(0, 1000) || null,
  };

  if (input.draftId) {
    const updated = await prisma.leavePlanDraft.updateMany({
      where: { id: input.draftId, organizationId: user.organizationId, createdByUserId: user.id },
      data,
    });
    if (updated.count === 1) {
      const row = await prisma.leavePlanDraft.findUniqueOrThrow({ where: { id: input.draftId }, select: draftSelect });
      return { ok: true, draft: toDraft(row, user.employeeId ?? null) };
    }
  }

  const count = await prisma.leavePlanDraft.count({ where: { organizationId: user.organizationId, createdByUserId: user.id } });
  if (count >= MAX_PLAN_DRAFTS) {
    return { ok: false, message: `You can keep ${MAX_PLAN_DRAFTS} saved plans. Send or delete one first.` };
  }
  const row = await prisma.leavePlanDraft.create({
    data: { ...data, organizationId: user.organizationId, createdByUserId: user.id },
    select: draftSelect,
  });
  return { ok: true, draft: toDraft(row, user.employeeId ?? null) };
}

/** Delete one of your saved plans. */
export async function deleteLeavePlanDraft(draftId: string): Promise<{ ok: boolean }> {
  const user = await requireCurrentUser();
  const removed = await prisma.leavePlanDraft.deleteMany({
    where: { id: draftId, organizationId: user.organizationId, createdByUserId: user.id },
  });
  return { ok: removed.count === 1 };
}
