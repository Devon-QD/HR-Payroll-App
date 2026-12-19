"use server";

/** Propose, decide, cancel and end a change of position. */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { openLinks } from "@/src/modules/hr/data/get-job-changes";
import { isDay, isJobChangeKind, placementOf, type ImpactRow, type JobChangeInput, type Placement } from "@/src/modules/hr/lib/job-change";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { assessSeatChange } from "@/src/modules/hr/services/job-change-impact";
import { cancelJobChange, decideJobChange, endExtraSeat, proposeJobChange, type JobChangeResult } from "@/src/modules/hr/services/job-changes";
import type { LifecycleActor } from "@/src/modules/hr/services/lifecycle-tasks";

const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");

async function hrActor() {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return gate;
  const actor: LifecycleActor = { userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  return { ok: true as const, actor, can: (permission: string) => gate.actor.can(permission) };
}

const refresh = () => {
  // A position shows on the profile, the structure, leave, contracts and To do.
  revalidatePath("/people", "layout");
  revalidatePath("/governance", "layout");
  revalidatePath("/notifications");
  revalidatePath("/");
};

const clean = (input: JobChangeInput): JobChangeInput => ({
  employeeId: text(input?.employeeId, 60), kind: text(input?.kind, 40), effectiveFrom: text(input?.effectiveFrom, 10), effectiveTo: text(input?.effectiveTo, 10), departmentId: text(input?.departmentId, 60), positionId: text(input?.positionId, 60),
  reportsToPositionId: text(input?.reportsToPositionId, 60), referenceNumber: text(input?.referenceNumber, 200), reason: text(input?.reason, 2000), notes: text(input?.notes, 2000),
});

export type ImpactAnswer = { ok: true; rows: ImpactRow[] } | { ok: false; message: string };

/** The check before anything is proposed. It only reads. */
export async function previewJobChange(input: JobChangeInput): Promise<ImpactAnswer> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const given = clean(input);
  if (!isJobChangeKind(given.kind) || !isDay(given.effectiveFrom) || !given.departmentId) return { ok: false, message: "Choose the change, the day and the department first." };
  const { organizationId } = gate.actor;
  const [employee, department, position] = await Promise.all([
    prisma.employee.count({ where: { id: given.employeeId, organizationId, AND: staffOnlyEmployeeWhere() } }),
    prisma.department.count({ where: { id: given.departmentId, organizationId } }),
    given.positionId ? prisma.position.count({ where: { id: given.positionId, departmentId: given.departmentId } }) : 1,
  ]);
  if (!employee || !department || !position) return { ok: false, message: "We couldn't find the person, department or position you chose. It may have been removed — refresh the page and choose again." };
  const placement: Placement = placementOf(given.kind);
  const rows = await assessSeatChange(organizationId, given.employeeId, { placement, departmentId: given.departmentId, positionId: given.positionId || null, reportsToPositionId: placement === "MOVE" ? given.reportsToPositionId || null : null, from: given.effectiveFrom, to: isDay(given.effectiveTo) ? given.effectiveTo : null });
  return { ok: true, rows: openLinks(rows, gate.can) };
}

export async function planJobChange(input: JobChangeInput): Promise<JobChangeResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await proposeJobChange(gate.actor, clean(input));
  if (result.ok) refresh();
  return result;
}

export async function answerJobChange(input: { id: string; approve: boolean; note: string; seen: string }): Promise<JobChangeResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const id = text(input?.id, 60);
  const row = await prisma.employeeJobChange.findFirst({ where: { id, organizationId: gate.actor.organizationId } });
  if (!row) return { ok: false, message: "We couldn't find this job change. It may have been deleted — refresh the page." };
  // Worked out again here, so what is kept is what was true at the decision.
  const impact = input.approve === true ? await assessSeatChange(row.organizationId, row.employeeId, { placement: row.placement as Placement, departmentId: row.toDepartmentId, positionId: row.toPositionId, reportsToPositionId: row.reportsToPositionId, from: row.effectiveFrom.toISOString().slice(0, 10), to: row.effectiveTo?.toISOString().slice(0, 10) ?? null }) : [];
  const result = await decideJobChange(gate.actor, { id, approve: input.approve === true, note: text(input.note, 1000), seen: text(input.seen, 40) }, impact);
  refresh();
  return result;
}

export async function withdrawJobChange(input: { id: string; reason: string }): Promise<JobChangeResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await cancelJobChange(gate.actor, { id: text(input?.id, 60), reason: text(input?.reason, 1000) });
  refresh();
  return result;
}

export async function endExtraPositionEarly(input: { id: string; lastDay: string; reason: string }): Promise<JobChangeResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await endExtraSeat(gate.actor, { id: text(input?.id, 60), lastDay: text(input?.lastDay, 10), reason: text(input?.reason, 1000) });
  refresh();
  return result;
}
