"use server";

/** Changes from the Equipment, Login and Hand over cards of an exit. */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { isExceptionKind } from "@/src/modules/assets/lib/exit-assets";
import { setExitException } from "@/src/modules/assets/services/exit-assets";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { setAccessEnd, type AccessChoice } from "@/src/modules/hr/services/exit-access";
import { HANDOVER_KINDS, moveResponsibilities, type HandoverKind } from "@/src/modules/hr/services/exit-handover";
import { reconcileCase, type LifecycleActor, type TaskResult } from "@/src/modules/hr/services/lifecycle-tasks";

const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function refresh() {
  revalidatePath("/people/employees/[id]/lifecycle", "page");
  revalidatePath("/people/lifecycle", "layout");
  revalidatePath("/notifications");
  revalidatePath("/me");
}

async function hrActor() {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return gate;
  const actor: LifecycleActor = { userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  return { ok: true as const, actor, can: (permission: string) => gate.actor.can(permission) };
}

/** Let one item go unreturned, or end that. Needs the right to write equipment off. */
export async function decideExitEquipment(input: { itemId: string; kind: string | null; reason: string }): Promise<TaskResult> {
  const gate = await requireAssetActor("approve_disposal");
  if (!gate.ok) return { ok: false, message: gate.message };
  const organizationId = await requireSessionOrganizationId();
  const itemId = text(input?.itemId, 60);
  if (input?.kind != null && !isExceptionKind(input.kind)) return { ok: false, message: "Choose what happened to it." };
  const item = await prisma.exitAssetItem.findFirst({ where: { id: itemId, case: { organizationId } }, select: { assetId: true } });
  if (!item) return { ok: false, message: "We couldn't find this item. It may have been deleted — refresh the page." };
  const [exists, inReach] = await Promise.all([
    prisma.asset.count({ where: { id: item.assetId, organizationId } }),
    prisma.asset.count({ where: { AND: [{ id: item.assetId, organizationId }, gate.access.where("approve_disposal")] } }),
  ]);
  if (exists && !inReach) return { ok: false, message: "Your asset access does not cover this item." };
  const result = await setExitException(
    { userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId, audit: await getAuditRequestMetadata() },
    { itemId, kind: input.kind as Parameters<typeof setExitException>[1]["kind"], reason: text(input.reason) },
  );
  if (!result.ok) return result;
  await reconcileCase("offboarding", result.caseId).catch((error) => console.error("[exit] not brought up to date yet:", error));
  refresh();
  return { ok: true, message: result.message };
}

export async function setLoginClosingDay(caseId: string, choice: AccessChoice): Promise<TaskResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const clean: AccessChoice = choice?.when === "DAY" ? { when: "DAY", day: text(choice.day, 10) } : choice?.when === "LAST_DAY" ? { when: "LAST_DAY" } : { when: "BY_HAND" };
  const result = await setAccessEnd(gate.actor, text(caseId, 60), clean);
  if (result.ok) refresh();
  return result;
}

export async function handOver(input: { employeeId: string; kind: string; itemIds: string[]; toUserId: string; reason: string }): Promise<TaskResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  if (!(HANDOVER_KINDS as readonly string[]).includes(input?.kind) || !Array.isArray(input.itemIds)) return { ok: false, message: "Choose what to move." };
  const employeeId = text(input.employeeId, 60);
  const result = await moveResponsibilities(gate.actor, gate.can, {
    employeeId, kind: input.kind as HandoverKind, itemIds: input.itemIds.filter((id): id is string => typeof id === "string").slice(0, 500), toUserId: text(input.toUserId, 60), reason: text(input.reason),
  });
  const open = await prisma.employeeOffboardingCase.findFirst({ where: { employeeId, organizationId: gate.actor.organizationId, status: { in: ["OPEN", "CLEARED"] } }, select: { id: true } });
  if (open) await reconcileCase("offboarding", open.id).catch((error) => console.error("[exit] not brought up to date yet:", error));
  // Some may have moved before one was refused.
  refresh();
  revalidatePath("/governance", "layout");
  return result;
}

/** Whether the leaver sees their own part on Me. Off until HR turns it on. */
export async function shareExit(caseId: string, shared: boolean): Promise<TaskResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const id = text(caseId, 60);
  const ok = await prisma.$transaction(async (tx) => {
    const done = await tx.employeeOffboardingCase.updateMany({ where: { id, organizationId: gate.actor.organizationId, status: { in: ["OPEN", "CLEARED"] } }, data: { sharedWithEmployee: shared === true } });
    if (done.count !== 1) return false;
    await recordAuditEvent(tx, {
      userId: gate.actor.userId, organizationId: gate.actor.organizationId, moduleKey: "hr", action: "SHARE", entityType: "EmployeeOffboardingCase", entityId: id,
      description: shared ? "The leaver can see their part on Me." : "The leaver no longer sees their part on Me.", oldValues: null, newValues: { shared: shared === true }, ...gate.actor.audit,
    });
    return true;
  });
  if (!ok) return { ok: false, message: "That case was not found, or is closed." };
  refresh();
  return { ok: true, message: shared ? "They can now see it on Me." : "It no longer shows on Me." };
}
