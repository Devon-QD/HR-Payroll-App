"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  planPackChanges,
  readPackChoices,
} from "@/src/modules/hr/lib/employee-file-pack-choices";
import { ensureDefaultEmployeeFilePack } from "@/src/modules/hr/services/employee-file-packs";

export type PackChoicesState = { status: "idle" | "error" | "success"; message: string };

/**
 * Which documents the standard employee file asks for. Changes only the
 * slots whose choice changed; documents already filed are never touched.
 * Audited.
 */
export async function saveEmployeeFilePackChoices(
  _previous: PackChoicesState,
  formData: FormData,
): Promise<PackChoicesState> {
  const actor = await requireActor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const { id: packId } = await ensureDefaultEmployeeFilePack(organizationId);
  const current = await prisma.employeeFilePackItem.findMany({
    where: { packId },
    select: { itemType: true, required: true },
  });
  const plan = planPackChanges(current, readPackChoices(formData));
  if (plan.summary.length === 0) return { status: "success", message: "No change." };

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    if (plan.remove.length > 0) {
      await tx.employeeFilePackItem.deleteMany({
        where: { packId, itemType: { in: plan.remove } },
      });
    }
    for (const row of plan.add) {
      await tx.employeeFilePackItem.create({ data: { packId, ...row } });
    }
    for (const row of plan.change) {
      await tx.employeeFilePackItem.update({
        where: { packId_itemType: { packId, itemType: row.itemType } },
        data: { required: row.required },
      });
    }
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeFilePack",
      entityId: packId,
      description: `Employee file documents changed: ${plan.summary.join("; ")}.`,
      oldValues: { items: current },
      newValues: { add: plan.add, change: plan.change, remove: plan.remove },
      ...metadata,
    });
  });

  revalidatePath("/settings/employment");
  revalidatePath("/people", "layout");
  return { status: "success", message: "Saved: employee file documents updated." };
}
