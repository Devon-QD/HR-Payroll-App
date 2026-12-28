import { requestCache } from "@/src/lib/request-memo";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  getUserCapabilities,
  requireCapability,
  type UserCapabilities,
} from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isAssetAction, type AssetAction } from "@/src/modules/assets/authz/asset-actions";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { wholeRegisters } from "@/src/modules/inventory/lib/stock-registers";
import { groupFor } from "@/src/modules/assets/lib/asset-fields";
import {
  NO_ASSET_WHERE,
  type AssetGrant,
  type AssetGroupIndex,
} from "@/src/modules/assets/authz/asset-scope";
import {
  buildAssetAccess,
  permissionGrants,
  type AssetAccess,
} from "@/src/modules/assets/authz/asset-access";

export { buildAssetAccess, permissionGrants, type AssetAccess };

export function activeGrantWhere(now: Date): Prisma.AssetAccessGrantWhereInput {
  return {
    revokedAt: null,
    effectiveFrom: { lte: now },
    OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
  };
}

/** Active membership of a management group, as a Prisma filter. */
export function activeMembershipWhere(now: Date): Prisma.AssetGroupMemberWhereInput {
  return {
    endedAt: null,
    effectiveFrom: { lte: now },
    OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
    group: { isActive: true },
  };
}

/** Which group each category belongs to, and the location and department trees, for the scope rules. */
export async function loadAssetGroupIndex(organizationId: string): Promise<AssetGroupIndex> {
  const [definitions, locations, departments] = await Promise.all([
    prisma.assetCategoryDefinition.findMany({
      where: { organizationId },
      // Retired categories still own the assets registered under them.
      select: { id: true, parentId: true, managementGroupId: true, legacyCategory: true },
    }),
    // Every location (retired ones too): a grant on a building covers its rooms.
    prisma.location.findMany({ where: { organizationId }, select: { id: true, parentId: true } }),
    // Every department (inactive ones too): a grant on a division covers its units.
    prisma.department.findMany({ where: { organizationId }, select: { id: true, parentId: true } }),
  ]);
  const nodes = definitions.map((d) => ({
    ...d,
    code: "",
    name: "",
    isActive: true,
    sortOrder: 0,
  }));
  // A category without its own group belongs to its nearest ancestor's.
  return {
    definitionGroups: new Map(definitions.map((d) => [d.id, groupFor(d.id, nodes)])),
    legacyCategoryGroups: new Map(
      definitions
        .filter((d) => d.legacyCategory !== null)
        .map((d) => [d.legacyCategory as string, groupFor(d.id, nodes)]),
    ),
    locationParents: new Map(locations.map((l) => [l.id, l.parentId])),
    departmentParents: new Map(departments.map((d) => [d.id, d.parentId])),
  };
}

/**
 * The department a person works in now and every one above it: access given
 * to any of these reaches them. Empty for a leaver, a Board member or a
 * sign-in with no employee record.
 */
async function departmentsReaching(
  organizationId: string,
  employeeId: string | null | undefined,
  departmentParents: AssetGroupIndex["departmentParents"],
): Promise<string[]> {
  if (!employeeId) return [];
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId, ...worksHereWhere() },
    select: { departmentId: true },
  });
  const chain: string[] = [];
  let current: string | null | undefined = employee?.departmentId;
  while (current && !chain.includes(current)) {
    chain.push(current);
    current = departmentParents?.get(current);
  }
  return chain;
}

/** Staff who work here now, on leave included but not suspended: department access follows this. */
export function worksHereWhere() {
  return {
    ...staffOnlyEmployeeWhere(),
    isArchived: false,
    deletedAt: null,
    employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
  } satisfies Prisma.EmployeeWhereInput;
}

/**
 * Active stored grants for a user: directly, through a role they hold now,
 * through a management group they are an active member of, or through the
 * department they work in.
 */
export async function loadStoredGrants(
  organizationId: string,
  capabilities: Pick<UserCapabilities, "userId" | "roleCodes" | "employeeId">,
  departmentParents?: AssetGroupIndex["departmentParents"],
): Promise<AssetGrant[]> {
  const now = new Date();
  const active = activeGrantWhere(now);
  const departmentIds = await departmentsReaching(organizationId, capabilities.employeeId, departmentParents);
  const rows = await prisma.assetAccessGrant.findMany({
    where: {
      organizationId,
      ...active,
      AND: [
        {
          OR: [
            { userId: capabilities.userId },
            {
              role: {
                isActive: true,
                code: { in: capabilities.roleCodes },
                users: {
                  some: {
                    userId: capabilities.userId,
                    status: "ACTIVE",
                    effectiveFrom: { lte: now },
                    OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
                  },
                },
              },
            },
            {
              memberGroup: {
                isActive: true,
                members: { some: { userId: capabilities.userId, ...activeMembershipWhere(now) } },
              },
            },
            ...(departmentIds.length > 0
              ? [{ subjectDepartmentId: { in: departmentIds }, subjectDepartment: { isActive: true } }]
              : []),
          ],
        },
        // A delegated grant lapses with its parent.
        { OR: [{ delegatedFromGrantId: null }, { delegatedFrom: active }] },
      ],
    },
    select: {
      id: true,
      userId: true,
      roleId: true,
      subjectDepartmentId: true,
      actions: true,
      organisationWide: true,
      categoryCodes: true,
      locationIds: true,
      managementGroupIds: true,
      departmentIds: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    source: row.userId
      ? ("user" as const)
      : row.roleId
        ? ("role" as const)
        : row.subjectDepartmentId
          ? ("department" as const)
          : ("group" as const),
    actions: row.actions.filter(isAssetAction),
    organisationWide: row.organisationWide,
    categoryCodes: row.categoryCodes,
    locationIds: row.locationIds,
    managementGroupIds: row.managementGroupIds ?? [],
    departmentIds: row.departmentIds ?? [],
  }));
}

async function loadAssetAccess(): Promise<AssetAccess | null> {
  const [capabilities, organizationId] = await Promise.all([
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);
  if (!capabilities || !organizationId) return null;
  const groups = await loadAssetGroupIndex(organizationId);
  const stored = await loadStoredGrants(organizationId, capabilities, groups.departmentParents);
  const registerIds = [...wholeRegisters(stored).view];
  const registerStock =
    registerIds.length > 0 &&
    (await prisma.inventoryCategory.findFirst({ where: { organizationId, managementGroupId: { in: registerIds } }, select: { id: true } })) !== null;
  return buildAssetAccess({
    registerStock,
    capabilities,
    organizationId,
    grants: [...permissionGrants(capabilities), ...stored],
    groups,
  });
}

/** Deduped per request. Null when signed out. Ignores the feature flag. */
export const getAssetAccess = requestCache(loadAssetAccess);

export type AssetAccessDenial = { ok: false; status: 401 | 403 | 404 };

/** Non-throwing gate for routes (feature flag + any grant for the action). */
export async function checkAssetAccess(
  action: AssetAction,
): Promise<{ ok: true; access: AssetAccess } | AssetAccessDenial> {
  const [enabled, access] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess()]);
  if (!enabled) return { ok: false, status: 404 };
  if (!access) return { ok: false, status: 401 };
  if (!access.can(action)) return { ok: false, status: 403 };
  return { ok: true, access };
}

/** Page gate: login redirect when signed out, 404 when not allowed. */
export async function requireAssetAccess(action: AssetAction): Promise<AssetAccess> {
  const result = await checkAssetAccess(action);
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    notFound();
  }
  return result.access;
}

export const ASSET_ACTION_DENIED_MESSAGE = "You don't have access to do this. Ask an administrator if you need it.";

/**
 * Server-action gate: session checks (must-change-password etc.), feature
 * flag and any grant for the action. Callers must still check the specific
 * asset with `canOn` / `where` before writing.
 */
export async function requireAssetActor(
  action: AssetAction,
): Promise<
  | { ok: true; actor: UserCapabilities; access: AssetAccess }
  | { ok: false; message: string }
> {
  try {
    await requireCapability();
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : ASSET_ACTION_DENIED_MESSAGE,
    };
  }
  const result = await checkAssetAccess(action);
  if (!result.ok) {
    return {
      ok: false,
      message:
        result.status === 404 ? "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." : ASSET_ACTION_DENIED_MESSAGE,
    };
  }
  return { ok: true, actor: result.access.capabilities, access: result.access };
}

/**
 * Prisma filter for the signed-in user's scope on an action. Fails closed:
 * signed out (or a background job with no session) matches nothing, so jobs
 * must query directly, never through request-scoped loaders.
 */
export async function assetWhereFor(action: AssetAction): Promise<Prisma.AssetWhereInput> {
  const access = await getAssetAccess();
  return access ? access.where(action) : NO_ASSET_WHERE;
}

/** Client-only nav marker for users who see assets through scoped grants. */
export const SCOPED_ASSET_NAV_PERMISSION = "assets.scoped_view";
/** Client-only marker: may add assets to a register they manage (shows New asset). */
export const SCOPED_ASSET_REGISTER_PERMISSION = "assets.scoped_register";

export async function getScopedAssetNavPermissions(): Promise<string[]> {
  if (!(await isFeatureEnabled("assets"))) return [];
  const access = await getAssetAccess();
  if (!access?.can("view")) return [];
  return [SCOPED_ASSET_NAV_PERMISSION, ...(access.can("register") ? [SCOPED_ASSET_REGISTER_PERMISSION] : [])];
}
