"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { activeGrantWhere, requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import {
  parseRegisterEntries,
  planRegisterAccess,
  REGISTER_LEVEL_ACTIONS,
  REGISTER_LEVEL_LABELS,
  type RegisterAccessEntry,
  simpleRegisterGrant,
} from "@/src/modules/assets/lib/asset-registers";
import { revokeGrantTree } from "@/src/modules/assets/services/revoke-grant-tree";
import { staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";

export type SaveRegisterAccessResult = { ok: boolean; message: string };

const CHANGED = "Someone else changed who manages this register. Close this and open it again to see their change.";

/**
 * Saves who looks after one register: ends what was taken off or changed and
 * gives what was added. Access the panel cannot show is never touched. Rows
 * are kept and every change is audited.
 */
export async function saveRegisterAccess(input: {
  registerId: string;
  /** The access rows the panel was opened with. */
  openedWith: string[];
  entries: string;
}): Promise<SaveRegisterAccessResult> {
  const auth = await requireAssetActor("manage_permissions");
  if (!auth.ok) return { ok: false, message: auth.message };
  const { access } = auth;
  if (!access.canEverywhere("manage_permissions")) return { ok: false, message: "Only an administrator can change who manages a register." };
  const { organizationId } = access;
  const userId = access.capabilities.userId;

  const registerId = typeof input?.registerId === "string" ? input.registerId : "";
  const wanted = typeof input?.entries === "string" ? parseRegisterEntries(input.entries) : null;
  if (!registerId || !wanted || !Array.isArray(input.openedWith)) {
    return { ok: false, message: "Those choices couldn't be read. Refresh the page and try again." };
  }
  const register = await prisma.assetManagementGroup.findFirst({
    where: { id: registerId, organizationId, isActive: true },
    select: { id: true, name: true },
  });
  if (!register) return { ok: false, message: "We couldn't find this register. It may have been switched off. Refresh the page." };

  const audit = await getAuditRequestMetadata();
  const now = new Date();
  const result = await prisma.$transaction(async (tx): Promise<SaveRegisterAccessResult> => {
    await lockAdvisoryXact(tx, "asset-register-access", registerId);
    const rows = await tx.assetAccessGrant.findMany({
      where: {
        organizationId,
        managementGroupIds: { has: registerId },
        // The same people the panel lists.
        OR: [{ subjectDepartmentId: { not: null } }, { user: { isActive: true, ...staffOnlyUserWhere() } }],
        AND: [activeGrantWhere(now)],
      },
    });
    const current: Array<RegisterAccessEntry & { grantId: string }> = rows.flatMap((row) => {
      const kind = row.userId ? ("user" as const) : ("department" as const);
      const simple = simpleRegisterGrant({ ...row, subjectKind: kind });
      const id = row.userId ?? row.subjectDepartmentId;
      return simple && id ? [{ grantId: row.id, kind, id, level: simple.level }] : [];
    });
    const seen = new Set(input.openedWith);
    if (current.length !== seen.size || current.some((row) => !seen.has(row.grantId))) return { ok: false, message: CHANGED };

    const plan = planRegisterAccess(current, wanted);
    const already = new Set(current.map((row) => `${row.kind}:${row.id}`));
    const added = plan.give.filter((entry) => !already.has(`${entry.kind}:${entry.id}`));
    const ids = (kind: RegisterAccessEntry["kind"]) => added.filter((entry) => entry.kind === kind).map((entry) => entry.id);
    const [departments, users] = await Promise.all([
      tx.department.count({ where: { organizationId, isActive: true, id: { in: ids("department") } } }),
      tx.user.count({ where: { organizationId, isActive: true, id: { in: ids("user") }, ...staffOnlyUserWhere() } }),
    ]);
    if (departments !== ids("department").length || users !== ids("user").length) {
      return { ok: false, message: "A department or person you chose is no longer available. Refresh the page and choose again." };
    }
    if (plan.revoke.length === 0 && plan.give.length === 0) return { ok: true, message: "Nothing changed." };

    const ended = await revokeGrantTree(tx, plan.revoke, { at: now, byUserId: userId, reason: "Changed on Who manages what" });
    for (const id of ended) {
      const row = current.find((entry) => entry.grantId === id);
      await tx.auditEvent.create({
        data: {
          userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_ACCESS_REVOKED",
          entityType: "AssetAccessGrant",
          entityId: id,
          description: row ? `Ended access to the ${register.name} register.` : "Revoked with the grant it was delegated from.",
          ...(row ? { oldValues: { subjectKind: row.kind, subjectId: row.id, level: row.level, managementGroupIds: [registerId] } } : {}),
          newValues: { revokedAt: now.toISOString() },
          ...audit,
        },
      });
    }
    for (const entry of plan.give) {
      const actions = [...REGISTER_LEVEL_ACTIONS[entry.level]];
      const created = await tx.assetAccessGrant.create({
        data: {
          organizationId,
          userId: entry.kind === "user" ? entry.id : null,
          subjectDepartmentId: entry.kind === "department" ? entry.id : null,
          actions,
          organisationWide: false,
          managementGroupIds: [registerId],
          effectiveFrom: now,
          reason: "Who manages what",
          createdByUserId: userId,
        },
      });
      await tx.auditEvent.create({
        data: {
          userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_ACCESS_GRANTED",
          entityType: "AssetAccessGrant",
          entityId: created.id,
          description: `Gave ${REGISTER_LEVEL_LABELS[entry.level]} access to the ${register.name} register.`,
          newValues: { subjectKind: entry.kind, subjectId: entry.id, level: entry.level, actions, managementGroupIds: [registerId] },
          ...audit,
        },
      });
    }
    return { ok: true, message: `Saved who manages ${register.name}.` };
  });

  if (result.ok) revalidatePath("/assets/access");
  return result;
}
