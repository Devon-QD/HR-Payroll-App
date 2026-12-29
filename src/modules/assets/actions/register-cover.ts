"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { APP_TIME_ZONE, todayIsoDate } from "@/src/lib/today";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";
import { coverDatesError, registerCover } from "@/src/modules/assets/lib/register-cover";
import { revokeGrantTree } from "@/src/modules/assets/services/revoke-grant-tree";
import { staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";
import { zonedDayStartUtc } from "@/src/modules/registry/data/get-registry";

export type RegisterCoverResult = { ok: boolean; message: string };

const LOST = "We couldn't find this register. It may have been switched off. Refresh the page.";

async function gate() {
  const auth = await requireAssetActor("manage_permissions");
  if (!auth.ok) return { ok: false as const, message: auth.message };
  if (!auth.access.canEverywhere("manage_permissions")) return { ok: false as const, message: "Only an administrator can change who manages a register." };
  return { ok: true as const, organizationId: auth.access.organizationId, userId: auth.access.capabilities.userId };
}

/** Lets one person manage a register between two days, both included. It ends by itself. */
export async function addRegisterCover(input: { registerId: string; userId: string; from: string; until: string }): Promise<RegisterCoverResult> {
  const actor = await gate();
  if (!actor.ok) return actor;
  const read = (value: unknown) => (typeof value === "string" ? value : "");
  const [registerId, coverId, from, until] = [read(input?.registerId), read(input?.userId), read(input?.from), read(input?.until)];
  if (!coverId) return { ok: false, message: "Choose who covers." };
  const today = todayIsoDate();
  const problem = coverDatesError(from, until, today);
  if (problem) return { ok: false, message: problem };
  const { organizationId } = actor;
  const [register, person] = await Promise.all([
    prisma.assetManagementGroup.findFirst({ where: { id: registerId, organizationId, isActive: true }, select: { name: true } }),
    prisma.user.findFirst({ where: { id: coverId, organizationId, isActive: true, ...staffOnlyUserWhere() }, select: { firstName: true, lastName: true } }),
  ]);
  if (!register) return { ok: false, message: LOST };
  if (!person) return { ok: false, message: "This person is no longer available. Refresh the page and choose again." };

  const now = new Date();
  const effectiveFrom = from === today ? now : zonedDayStartUtc(from, APP_TIME_ZONE);
  const dayAfter = new Date(Date.parse(until) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const effectiveUntil = new Date(zonedDayStartUtc(dayAfter, APP_TIME_ZONE).getTime() - 1);
  const name = `${person.firstName} ${person.lastName}`.trim();
  const actions = [...REGISTER_LEVEL_ACTIONS.MANAGE];
  const audit = await getAuditRequestMetadata();
  const result = await prisma.$transaction(async (tx): Promise<RegisterCoverResult> => {
    await lockAdvisoryXact(tx, "asset-register-access", registerId);
    const same = await tx.assetAccessGrant.findMany({
      where: { organizationId, userId: coverId, managementGroupIds: { has: registerId }, revokedAt: null, effectiveUntil: { gt: effectiveFrom }, effectiveFrom: { lte: effectiveUntil } },
    });
    if (same.some((grant) => registerCover({ ...grant, subjectKind: "user" }))) return { ok: false, message: `${name} already covers ${register.name} on some of these days. End that first.` };
    const created = await tx.assetAccessGrant.create({
      data: { organizationId, userId: coverId, actions, organisationWide: false, managementGroupIds: [registerId], effectiveFrom, effectiveUntil, reason: "Cover", createdByUserId: actor.userId },
    });
    await tx.auditEvent.create({
      data: {
        userId: actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_ACCESS_GRANTED",
        entityType: "AssetAccessGrant",
        entityId: created.id,
        description: `${name} covers the ${register.name} register until ${formatDisplayDate(until)}.`,
        newValues: { subjectKind: "user", subjectId: coverId, level: "MANAGE", actions, managementGroupIds: [registerId], effectiveFrom: effectiveFrom.toISOString(), effectiveUntil: effectiveUntil.toISOString() },
        ...audit,
      },
    });
    return { ok: true, message: `${name} covers ${register.name} until ${formatDisplayDate(until)}.` };
  });
  if (result.ok) revalidatePath("/assets/access");
  return result;
}

export async function endRegisterCover(input: { grantId: string }): Promise<RegisterCoverResult> {
  const actor = await gate();
  if (!actor.ok) return actor;
  const { organizationId } = actor;
  const now = new Date();
  const grant = await prisma.assetAccessGrant.findFirst({ where: { id: typeof input?.grantId === "string" ? input.grantId : "", organizationId, revokedAt: null, effectiveUntil: { gt: now } } });
  if (!grant || !grant.userId || !registerCover({ ...grant, subjectKind: "user" })) return { ok: false, message: "This cover has ended already. Refresh the page." };
  const audit = await getAuditRequestMetadata();
  await prisma.$transaction(async (tx) => {
    const ended = await revokeGrantTree(tx, [grant.id], { at: now, byUserId: actor.userId, reason: "Cover ended early" });
    await tx.auditEvent.createMany({
      data: ended.map((id) => ({
        userId: actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_ACCESS_REVOKED",
        entityType: "AssetAccessGrant",
        entityId: id,
        description: id === grant.id ? "Ended cover early." : "Revoked with the grant it was delegated from.",
        ...(id === grant.id ? { oldValues: { subjectId: grant.userId, managementGroupIds: grant.managementGroupIds, effectiveUntil: grant.effectiveUntil!.toISOString() } } : {}),
        newValues: { revokedAt: now.toISOString() },
        ...audit,
      })),
    });
  });
  revalidatePath("/assets/access");
  return { ok: true, message: "Cover ended." };
}
