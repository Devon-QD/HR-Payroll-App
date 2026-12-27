"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { askForLeaveChange, changeWorkflow, withdrawPendingChange } from "@/src/modules/governance/services/leave-change";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";

/** The employee, or a leave manager for someone else's leave. */
async function changer(leaveRequestId: string) {
  const user = await assertSession().catch(() => null);
  if (!user) return refuse("Sign in again to continue.");
  const r = await prisma.leaveRequest.findFirst({ where: { id: String(leaveRequestId), organizationId: user.organizationId }, select: { id: true, employeeId: true, leaveTypeId: true, leaveType: { select: { category: true } } } });
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { employeeId: true } });
  if (!r || (r.employeeId !== me?.employeeId && !(await getUserCapabilities())?.can("leave.manage"))) return refuse("Only the employee or HR can change this leave.");
  const actor: Actor = { userId: user.id, organizationId: user.organizationId, audit: await getAuditRequestMetadata() };
  return { ok: true as const, actor, request: r };
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(`${v}T00:00:00.000Z`) : null);

function refresh(id: string) {
  revalidatePath(`/people/leave/${id}`);
  revalidatePath("/people/leave");
  revalidatePath("/people/leave/approvals");
}

export async function changeLeaveDates(input: { leaveRequestId: string; from: string; to: string; reason: string }): Promise<Result> {
  const gate = await changer(input.leaveRequestId);
  if (!gate.ok) return gate;
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 1000) : "";
  if (reason.length < 3) return refuse("Say why the dates change.");
  const workflow = await changeWorkflow({ organizationId: gate.actor.organizationId, employeeId: gate.request.employeeId, category: gate.request.leaveType.category, leaveTypeId: gate.request.leaveTypeId, kind: "DATES" });
  if (!workflow) return refuse("Changing dates is not available yet. Cancel this leave and apply again.");
  const result = await askForLeaveChange(gate.actor, { leaveRequestId: gate.request.id, kind: "DATES", workflow, from: day(input.from), to: day(input.to), reason });
  if (result.ok) refresh(gate.request.id);
  return result;
}

export async function withdrawLeaveChange(leaveRequestId: string): Promise<Result> {
  const gate = await changer(leaveRequestId);
  if (!gate.ok) return gate;
  const done = await prisma.$transaction((tx) => withdrawPendingChange(tx, gate.request.id, gate.actor.userId, null), { maxWait: 10_000, timeout: 30_000 });
  if (!done) return refuse("Nothing is waiting any more. Refresh to see the result.");
  await deliverSoon(gate.actor.organizationId);
  refresh(gate.request.id);
  return { ok: true, message: "Withdrawn. Your leave stays as it was." };
}
