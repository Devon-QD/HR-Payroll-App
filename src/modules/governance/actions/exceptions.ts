"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { recheckWorkflow } from "@/src/modules/governance/services/engine";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { refuse, type Result } from "@/src/modules/governance/services/shared";
import { workflowSubject } from "@/src/modules/governance/services/subjects";

/** Work out the officer again, after the structure or an authority was corrected. */
export async function recheckException(instanceId: string): Promise<Result> {
  const gate = await requireActor();
  if (!gate.ok) return refuse(gate.message);
  const organizationId = await requireSessionOrganizationId();
  const row = typeof instanceId === "string" ? await prisma.workflowInstance.findFirst({ where: { id: instanceId, organizationId, engineVersion: 2 }, select: { subjectType: true, subjectEmployeeId: true } }) : null;
  if (!row || !gate.actor.can(workflowSubject(row.subjectType).manageCapability) || (row.subjectEmployeeId && row.subjectEmployeeId === gate.actor.employeeId)) return refuse("You cannot change who signs this request.");
  await recheckWorkflow(instanceId, { actorUserId: gate.actor.userId, reason: "Checked again from the exception queue." });
  await deliverSoon(organizationId);
  revalidatePath("/governance/exceptions");
  const held = await prisma.workflowTask.count({ where: { instanceId, status: "HELD" } });
  return { ok: true, message: held ? "Checked. There is still nobody who can sign it." : "Checked. It is with an officer." };
}
