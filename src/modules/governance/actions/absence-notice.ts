"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { reportAbsence, withdrawNotice } from "@/src/modules/governance/services/absence-notice";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import { isLeaveOnBehalfTargetAllowed } from "@/src/modules/hr/lib/leave-request-mode";

async function signedIn() {
  const user = await assertSession().catch(() => null);
  const capabilities = user ? await getUserCapabilities() : null;
  if (!user || !capabilities) return null;
  const actor: Actor = { userId: user.id, organizationId: user.organizationId, audit: await getAuditRequestMetadata() };
  return { actor, capabilities };
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(`${v}T00:00:00.000Z`) : null);

function refresh(id: string) {
  revalidatePath(`/people/leave/absences/${id}`);
  revalidatePath("/people/leave/absences");
  revalidatePath("/people/leave/approvals");
  revalidatePath("/me/leave");
}

/** `employeeId` null = myself. Anyone else must be in my team, or I am a leave manager. */
export async function sendAbsenceNotice(input: { employeeId: string | null; kind: string; from: string; to: string; note: string }): Promise<Result<{ noticeId: string }>> {
  const who = await signedIn();
  if (!who) return refuse("Sign in again to continue.");
  const { actor, capabilities } = who;
  const other = typeof input.employeeId === "string" && input.employeeId !== capabilities.employeeId ? input.employeeId : null;
  if (other ? !isLeaveOnBehalfTargetAllowed(await getLeaveOnBehalfScope(capabilities), other) : !capabilities.employeeId || !capabilities.can("leave.request")) return refuse(other ? "You can report an absence only for people who report to you directly." : "Your account cannot report an absence. Ask HR.");
  const to = day(input.to);
  if (input.to && !to) return refuse("Check the last day.");
  const result = await reportAbsence(actor, { employeeId: other ?? capabilities.employeeId!, kind: String(input.kind), from: day(input.from), to, note: typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null });
  if (result.ok) refresh(result.noticeId);
  return result;
}

export async function withdrawAbsenceNotice(noticeId: string): Promise<Result> {
  const who = await signedIn();
  if (!who) return refuse("Sign in again to continue.");
  const row = await prisma.absenceNotice.findFirst({ where: { id: String(noticeId), organizationId: who.actor.organizationId }, select: { id: true, employeeId: true, reportedByUserId: true } });
  if (!row || (row.employeeId !== who.capabilities.employeeId && row.reportedByUserId !== who.actor.userId && !who.capabilities.can("leave.manage"))) return refuse("Only the employee, the person who sent it or HR can withdraw this notice.");
  const result = await withdrawNotice(who.actor, row.id);
  if (result.ok) refresh(row.id);
  return result;
}
