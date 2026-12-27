"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { validateOverrideText } from "@/src/modules/hr/lib/leave-rules";

export type RecognisedServiceState = { status: "idle" | "error" | "success"; message: string; fieldErrors?: Record<string, string> };

const iso = (value: Date) => value.toISOString().slice(0, 10);
const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

/**
 * Count earlier service for one person's leave, or stop counting it. The hire
 * date, contracts and balances stay as they are; what was recorded before is
 * kept as history. Applies to leave given from now on.
 */
export async function saveRecognisedService(_previous: RecognisedServiceState, formData: FormData): Promise<RecognisedServiceState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await requireSessionOrganizationId();
  const employeeId = text(formData, "employeeId");
  const person = await prisma.employee.findFirst({ where: { id: employeeId, organizationId, deletedAt: null }, select: { id: true, employeeNumber: true, firstName: true, lastName: true, hireDate: true } });
  if (!person) return { status: "error", message: "We couldn't find this employee. Their record may have been deleted. Refresh the page." };
  if (actor.actor.employeeId === person.id) return { status: "error", message: "Someone else in HR has to change your own service." };

  const stop = text(formData, "intent") === "stop";
  const serviceFrom = text(formData, "serviceFrom");
  const reason = text(formData, "reason");
  const authority = text(formData, "authority");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(serviceFrom) ? new Date(`${serviceFrom}T00:00:00.000Z`) : null;
  if (!stop) {
    const fieldErrors: Record<string, string> = validateOverrideText({ reason, authority });
    if (!person.hireDate) fieldErrors.serviceFrom = "Their record has no hire date. Add it first.";
    else if (!date || Number.isNaN(date.getTime()) || iso(date) !== serviceFrom) fieldErrors.serviceFrom = "Enter the date their earlier service started.";
    else if (date >= person.hireDate) fieldErrors.serviceFrom = `Enter a date before their hire date, ${iso(person.hireDate)}.`;
    else if (date.getUTCFullYear() < 1940) fieldErrors.serviceFrom = "Check the year.";
    if (Object.keys(fieldErrors).length > 0) return { status: "error", message: "Not saved. Check the marked boxes.", fieldErrors };
  }

  const who = `${person.employeeNumber} — ${person.firstName} ${person.lastName}`;
  const metadata = await getAuditRequestMetadata(formData);
  const found = await prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "recognised-service", person.id);
    const before = await tx.employeeRecognisedService.findFirst({ where: { employeeId: person.id, endedAt: null } });
    if (stop && !before) return false;
    if (before) await tx.employeeRecognisedService.update({ where: { id: before.id }, data: { endedAt: new Date(), endedByUserId: actor.actor.userId } });
    const saved = stop ? null : await tx.employeeRecognisedService.create({ data: { organizationId, employeeId: person.id, serviceFrom: date!, hireDate: person.hireDate!, reason, authority, recordedByUserId: actor.actor.userId } });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: saved ? "CREATE" : "UPDATE",
      entityType: "EmployeeRecognisedService",
      entityId: (saved ?? before)!.id,
      description: saved ? `Counted service from ${serviceFrom} for ${who}'s leave. Authority: ${authority}.` : `Stopped counting earlier service from ${iso(before!.serviceFrom)} for ${who}'s leave.`,
      oldValues: before ? { serviceFrom: iso(before.serviceFrom), reason: before.reason, authority: before.authority } : undefined,
      newValues: saved ? { serviceFrom, reason, authority } : { stopped: true },
      ...metadata,
    });
    return true;
  });
  revalidatePath("/people/leave/balances");
  if (!found) return { status: "error", message: "No earlier service is being counted. Refresh the page." };
  return { status: "success", message: stop ? "Earlier service is no longer counted. Balances already given stay as they are." : "Saved. It applies to leave given from now on; balances already given stay as they are." };
}
