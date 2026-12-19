"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireCapability } from "@/src/modules/auth/data/get-user-capabilities";
import {
  activeGrantWhere,
  getAssetAccess,
  loadAssetGroupIndex,
} from "@/src/modules/assets/authz/get-asset-access";
import { isAssetAction } from "@/src/modules/assets/authz/asset-actions";
import { validateAssetGrantInput } from "@/src/modules/assets/authz/asset-grant-input";

export type AssetGrantFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

const ACCESS_PATH = "/assets/access";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function list(formData: FormData, key: string): string[] {
  return formData
    .getAll(key)
    .flatMap((value) => (typeof value === "string" ? [value.trim()] : []))
    .filter(Boolean);
}

function dateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function requireGrantActor() {
  if (!(await isFeatureEnabled("assets"))) {
    return { ok: false as const, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }
  try {
    await requireCapability();
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "Sign in again to continue.",
    };
  }
  const access = await getAssetAccess();
  if (!access) {
    return { ok: false as const, message: "Sign in again to continue." };
  }
  return { ok: true as const, access };
}

/**
 * Give asset access: an administrator (organisation-wide manage_permissions)
 * gives any grant; anyone may delegate part of an active grant of their own,
 * narrower and time-limited. Audited.
 */
export async function createAssetAccessGrant(
  _previous: AssetGrantFormState,
  formData: FormData,
): Promise<AssetGrantFormState> {
  const auth = await requireGrantActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const { access } = auth;
  const actorUserId = access.capabilities.userId;
  const organizationId = access.organizationId;

  const kindRaw = text(formData, "subjectKind");
  const subjectKind = kindRaw === "role" ? "role" : kindRaw === "group" ? "group" : "user";
  const subjectId = text(
    formData,
    subjectKind === "role" ? "roleId" : subjectKind === "group" ? "memberGroupId" : "userId",
  );
  const effectiveFromRaw = text(formData, "effectiveFrom");
  const effectiveUntilRaw = text(formData, "effectiveUntil");
  const effectiveFrom = effectiveFromRaw ? dateOnly(effectiveFromRaw) : new Date();
  const effectiveUntil = effectiveUntilRaw ? dateOnly(effectiveUntilRaw) : null;
  if (!effectiveFrom || (effectiveUntilRaw && !effectiveUntil)) {
    return { status: "error", message: "Enter the dates as day/month/year, or pick them from the calendar." };
  }
  const delegatedFromGrantId = text(formData, "delegatedFromGrantId") || null;
  const locationIds = list(formData, "locationIds");
  const managementGroupIds = list(formData, "managementGroupIds");
  const departmentIds = list(formData, "departmentIds");

  const now = new Date();
  const [subjectExists, locations, groups, departments, parent, scopeIndex] = await Promise.all([
    !subjectId
      ? Promise.resolve(false)
      : subjectKind === "user"
        ? prisma.user
            .count({ where: { id: subjectId, organizationId, isActive: true } })
            .then((count) => count > 0)
        : subjectKind === "group"
          ? prisma.assetManagementGroup
              .count({ where: { id: subjectId, organizationId, isActive: true } })
              .then((count) => count > 0)
          : prisma.role
            .count({
              where: {
                id: subjectId,
                isActive: true,
                OR: [{ organizationId }, { organizationId: null }],
              },
            })
            .then((count) => count > 0),
    locationIds.length
      ? prisma.location.findMany({
          where: { organizationId, id: { in: locationIds }, status: "ACTIVE" },
          select: { id: true },
        })
      : Promise.resolve([]),
    managementGroupIds.length
      ? prisma.assetManagementGroup.findMany({
          where: { organizationId, id: { in: managementGroupIds }, isActive: true },
          select: { id: true },
        })
      : Promise.resolve([]),
    departmentIds.length
      ? prisma.department.findMany({
          where: { organizationId, id: { in: departmentIds }, isActive: true },
          select: { id: true },
        })
      : Promise.resolve([]),
    delegatedFromGrantId
      ? prisma.assetAccessGrant.findFirst({
          where: {
            id: delegatedFromGrantId,
            organizationId,
            userId: actorUserId,
            ...activeGrantWhere(now),
          },
          select: {
            id: true,
            userId: true,
            actions: true,
            organisationWide: true,
            categoryCodes: true,
            locationIds: true,
            managementGroupIds: true,
            departmentIds: true,
            effectiveUntil: true,
          },
        })
      : Promise.resolve(null),
    loadAssetGroupIndex(organizationId),
  ]);

  const validation = validateAssetGrantInput(
    {
      subjectKind,
      subjectId,
      actions: list(formData, "actions"),
      organisationWide: text(formData, "organisationWide") === "on",
      categoryCodes: list(formData, "categoryCodes"),
      locationIds,
      managementGroupIds,
      departmentIds,
      effectiveFrom,
      effectiveUntil,
      reason: text(formData, "reason") || null,
      delegatedFromGrantId,
    },
    {
      knownLocationIds: new Set(locations.map((row) => row.id)),
      knownGroupIds: new Set(groups.map((row) => row.id)),
      knownDepartmentIds: new Set(departments.map((row) => row.id)),
      scopeIndex,
      subjectExists,
      actorIsAdministrator: access.canEverywhere("manage_permissions"),
      actorUserId,
      parent: parent
        ? {
            ...parent,
            source: "user",
            actions: parent.actions.filter(isAssetAction),
            managementGroupIds: parent.managementGroupIds ?? [],
            departmentIds: parent.departmentIds ?? [],
          }
        : null,
    },
  );
  if (!validation.ok) return { status: "error", message: validation.message };
  const { grant } = validation;

  const audit = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const created = await tx.assetAccessGrant.create({
      data: {
        organizationId,
        userId: grant.subjectKind === "user" ? grant.subjectId : null,
        roleId: grant.subjectKind === "role" ? grant.subjectId : null,
        memberGroupId: grant.subjectKind === "group" ? grant.subjectId : null,
        actions: grant.actions,
        organisationWide: grant.organisationWide,
        categoryCodes: grant.categoryCodes,
        locationIds: grant.locationIds,
        managementGroupIds: grant.managementGroupIds,
        departmentIds: grant.departmentIds,
        effectiveFrom: grant.effectiveFrom,
        effectiveUntil: grant.effectiveUntil,
        reason: grant.reason,
        delegatedFromGrantId: grant.delegatedFromGrantId,
        createdByUserId: actorUserId,
      },
    });
    await tx.auditEvent.create({
      data: {
        userId: actorUserId,
        organizationId,
        moduleKey: "assets",
        action: grant.delegatedFromGrantId ? "ASSET_ACCESS_DELEGATED" : "ASSET_ACCESS_GRANTED",
        entityType: "AssetAccessGrant",
        entityId: created.id,
        description: grant.delegatedFromGrantId
          ? "Delegated asset access."
          : "Gave asset access.",
        newValues: {
          subjectKind: grant.subjectKind,
          subjectId: grant.subjectId,
          actions: grant.actions,
          organisationWide: grant.organisationWide,
          categoryCodes: grant.categoryCodes,
          locationIds: grant.locationIds,
          managementGroupIds: grant.managementGroupIds,
          departmentIds: grant.departmentIds,
          effectiveFrom: grant.effectiveFrom.toISOString(),
          effectiveUntil: grant.effectiveUntil?.toISOString() ?? null,
          reason: grant.reason,
          delegatedFromGrantId: grant.delegatedFromGrantId,
        },
        ...audit,
      },
    });
  });

  revalidatePath(ACCESS_PATH);
  return { status: "success", message: "Access given." };
}

/**
 * Revoke a grant and every delegation made from it. Administrators revoke
 * anything; a delegator may revoke the delegations they made. Rows are kept.
 */
export async function revokeAssetAccessGrant(
  _previous: AssetGrantFormState,
  formData: FormData,
): Promise<AssetGrantFormState> {
  const auth = await requireGrantActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const { access } = auth;
  const actorUserId = access.capabilities.userId;
  const organizationId = access.organizationId;

  const grantId = text(formData, "grantId");
  const reason = text(formData, "reason");
  if (!grantId) return { status: "error", message: "Choose the access to revoke." };
  if (reason.length < 3) return { status: "error", message: "Add a short reason." };

  const target = await prisma.assetAccessGrant.findFirst({
    where: { id: grantId, organizationId, revokedAt: null },
    select: {
      id: true,
      userId: true,
      roleId: true,
      memberGroupId: true,
      actions: true,
      categoryCodes: true,
      locationIds: true,
      managementGroupIds: true,
      departmentIds: true,
      organisationWide: true,
      delegatedFromGrantId: true,
      createdByUserId: true,
    },
  });
  const allowed =
    target &&
    (access.canEverywhere("manage_permissions") ||
      (target.delegatedFromGrantId !== null && target.createdByUserId === actorUserId));
  if (!target || !allowed) {
    return { status: "error", message: "We couldn't find this access. It may have been deleted — refresh the page." };
  }

  const audit = await getAuditRequestMetadata(formData);
  const now = new Date();
  const revoked = await prisma.$transaction(async (tx) => {
    // Walk the delegation tree so no child outlives its parent.
    const ids: string[] = [];
    let frontier = [target.id];
    while (frontier.length > 0) {
      ids.push(...frontier);
      const children = await tx.assetAccessGrant.findMany({
        where: { delegatedFromGrantId: { in: frontier }, revokedAt: null },
        select: { id: true },
      });
      frontier = children.map((child) => child.id).filter((id) => !ids.includes(id));
    }
    await tx.assetAccessGrant.updateMany({
      where: { id: { in: ids }, revokedAt: null },
      data: { revokedAt: now, revokedByUserId: actorUserId, revokeReason: reason },
    });
    await tx.auditEvent.createMany({
      data: ids.map((id) => ({
        userId: actorUserId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_ACCESS_REVOKED",
        entityType: "AssetAccessGrant",
        entityId: id,
        description:
          id === target.id ? "Revoked asset access." : "Revoked with the grant it was delegated from.",
        oldValues:
          id === target.id
            ? {
                userId: target.userId,
                roleId: target.roleId,
                memberGroupId: target.memberGroupId,
                actions: target.actions,
                organisationWide: target.organisationWide,
                categoryCodes: target.categoryCodes,
                locationIds: target.locationIds,
                managementGroupIds: target.managementGroupIds,
                departmentIds: target.departmentIds,
              }
            : { delegatedFrom: target.id },
        newValues: { revokedAt: now.toISOString(), reason },
        ...audit,
      })),
    });
    return ids.length;
  });

  revalidatePath(ACCESS_PATH);
  return {
    status: "success",
    message: revoked > 1 ? `Access revoked, with ${revoked - 1} delegation(s) made from it.` : "Access revoked.",
  };
}
