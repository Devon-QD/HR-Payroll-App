"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernancePolicy, saveGovernancePolicy } from "@/src/modules/governance/services/policy";
import { changing } from "@/src/modules/governance/services/shared";
import { recheckAfterStructureChange } from "@/src/modules/governance/services/upkeep";
import { readMinimumChanges, readPeopleCount } from "@/src/modules/hr/lib/leave-cover";

export type LeaveCoverState = { status: "idle" | "error" | "success"; message: string };

function revalidate() {
  revalidatePath("/people/leave/cover");
  revalidatePath("/people/leave/calendar");
  revalidatePath("/people/structure", "layout");
  revalidatePath("/governance", "layout");
}

/** Most people away at once, and whether breaking a limit refuses or only warns. Same permission as the approval policy. */
export async function saveLeaveAwayLimit(_previous: LeaveCoverState, formData: FormData): Promise<LeaveCoverState> {
  const actor = await requireActor("governance.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const limit = readPeopleCount(formData.get("maxAway"), 1);
  if (!limit.ok) return { status: "error", message: "Most people away must be a whole number of 1 or more, or blank for no limit." };
  const organizationId = await requireSessionOrganizationId();
  const metadata = await getAuditRequestMetadata(formData);
  await changing(organizationId, async (tx) => {
    const before = await getGovernancePolicy(organizationId, tx);
    const after = { ...before, maxSimultaneousAbsences: limit.value, enforceStaffing: formData.get("enforce") === "on" };
    await saveGovernancePolicy(tx, organizationId, after);
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "workflow",
      action: "UPDATE",
      entityType: "GovernancePolicy",
      entityId: organizationId,
      description: "Changed the leave cover limits.",
      oldValues: { maxSimultaneousAbsences: before.maxSimultaneousAbsences, enforceStaffing: before.enforceStaffing },
      newValues: { maxSimultaneousAbsences: after.maxSimultaneousAbsences, enforceStaffing: after.enforceStaffing },
      ...metadata,
    });
  });
  await recheckAfterStructureChange(organizationId);
  revalidate();
  return { status: "success", message: "Leave limits saved." };
}

/** How many people each department needs at work. Same permission, and the same field, as the department's own page. */
export async function saveDepartmentMinimums(_previous: LeaveCoverState, formData: FormData): Promise<LeaveCoverState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const changes = readMinimumChanges(formData);
  if (!changes.ok) return { status: "error", message: changes.message };
  if (!changes.changes.length) return { status: "success", message: "Nothing changed." };
  const organizationId = await requireSessionOrganizationId();
  const metadata = await getAuditRequestMetadata(formData);
  const saved = await prisma.$transaction(async (tx) => {
    for (const change of changes.changes) {
      // Only where it still says what this person saw, so nobody's newer change is overwritten.
      const updated = await tx.department.updateMany({
        where: { id: change.departmentId, organizationId, minimumOnDuty: change.from },
        data: { minimumOnDuty: change.to },
      });
      if (updated.count !== 1) throw new StaleMinimumError();
      const department = await tx.department.findUniqueOrThrow({ where: { id: change.departmentId }, select: { name: true } });
      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "Department",
        entityId: change.departmentId,
        description: `Changed how many people ${department.name} needs at work.`,
        oldValues: { minimumOnDuty: change.from },
        newValues: { minimumOnDuty: change.to },
        ...metadata,
      });
    }
    return true;
  }).catch((error: unknown) => {
    if (error instanceof StaleMinimumError) return false;
    throw error;
  });
  if (!saved) return { status: "error", message: "A department was changed by someone else. Refresh the page and try again." };
  await recheckAfterStructureChange(organizationId);
  revalidate();
  return { status: "success", message: changes.changes.length === 1 ? "1 department saved." : `${changes.changes.length} departments saved.` };
}

class StaleMinimumError extends Error {}
