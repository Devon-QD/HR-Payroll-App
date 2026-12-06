import { cache } from "react";
import { notFound, redirect } from "next/navigation";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  DEFAULT_REGISTRY_SETTINGS,
  REGISTRY_SETTING_CODE,
  parseRegistrySettings,
  type RegistrySettings,
} from "@/src/modules/registry/lib/registry-rules";

/** Any of these opens the Registry workspace (when it is switched on). */
export const REGISTRY_WORKSPACE_PERMISSIONS = [
  "registry.generate",
  "registry.view_department",
  "registry.view",
  "registry.manage",
] as const;

export const REGISTRY_SETTINGS_PERMISSIONS = ["registry.manage", "registry.numbering.manage"] as const;

export type RegistryViewer = {
  userId: string;
  organizationId: string;
  /** The viewer's own department (through their employee record). */
  departmentId: string | null;
  timeZone: string;
  settings: RegistrySettings;
  canGenerate: boolean;
  canViewDepartment: boolean;
  canViewAll: boolean;
  canViewConfidential: boolean;
  canEdit: boolean;
  canCancel: boolean;
  canExport: boolean;
  canManage: boolean;
  canManageNumbering: boolean;
};

export const getRegistrySettings = cache(async (organizationId: string): Promise<RegistrySettings> => {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: REGISTRY_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return DEFAULT_REGISTRY_SETTINGS;
  return parseRegistrySettings(row.value);
});

/** The signed-in person's Registry rights; null when signed out. */
export const getRegistryViewer = cache(async (): Promise<RegistryViewer | null> => {
  const [user, capabilities] = await Promise.all([getCurrentUser(), getUserCapabilities()]);
  if (!user?.isActive || !capabilities) return null;
  const [settings, organization, employee] = await Promise.all([
    getRegistrySettings(user.organizationId),
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { defaultTimeZone: true } }),
    user.employeeId
      ? // board-allowed: the signed-in user's own department, by their employee id
        prisma.employee.findFirst({
          where: { id: user.employeeId, organizationId: user.organizationId },
          select: { departmentId: true },
        })
      : null,
  ]);
  const can = capabilities.can;
  return {
    userId: user.id,
    organizationId: user.organizationId,
    departmentId: employee?.departmentId ?? null,
    timeZone: organization?.defaultTimeZone ?? "America/Port_of_Spain",
    settings,
    canGenerate: can("registry.generate"),
    canViewDepartment: can("registry.view_department"),
    canViewAll: can("registry.view"),
    canViewConfidential: can("registry.view_confidential"),
    canEdit: can("registry.edit"),
    canCancel: can("registry.cancel"),
    canExport: can("registry.export"),
    canManage: can("registry.manage"),
    canManageNumbering: can("registry.numbering.manage"),
  };
});

export function hasWorkspaceAccess(viewer: RegistryViewer): boolean {
  return viewer.canGenerate || viewer.canViewDepartment || viewer.canViewAll || viewer.canManage;
}

/**
 * Page guard for /registry: the feature must be on and the viewer must hold
 * a Registry permission. Anything else is a 404, so the workspace is not
 * advertised to people who cannot use it.
 */
export async function requireRegistryViewer(): Promise<RegistryViewer> {
  const viewer = await getRegistryViewer();
  if (!viewer) redirect("/login");
  if (!viewer.settings.enabled || !hasWorkspaceAccess(viewer)) notFound();
  return viewer;
}

/** Page guard for Settings → Registry & Numbering (works while switched off). */
export async function requireRegistrySettingsViewer(
  need: "manage" | "numbering" | "either" = "either",
): Promise<RegistryViewer> {
  const viewer = await getRegistryViewer();
  if (!viewer) redirect("/login");
  const ok =
    need === "manage"
      ? viewer.canManage
      : need === "numbering"
        ? viewer.canManageNumbering
        : viewer.canManage || viewer.canManageNumbering;
  if (!ok) notFound();
  return viewer;
}

/**
 * Records the viewer may see. Enforced in every query (register, record
 * page, search, export, palette) — never by hiding links alone.
 *
 * - Own records are always visible to their creator.
 * - registry.view: the whole organisation; registry.view_department: the
 *   viewer's own department.
 * - Confidential and restricted records additionally need
 *   registry.view_confidential (their creator always keeps access).
 */
export function recordVisibilityWhere(viewer: RegistryViewer): Prisma.RegistryRecordWhereInput {
  // Note: an empty `{}` inside OR does not mean "everything" to Prisma, so
  // the organisation-wide case adds no scope condition at all.
  const and: Prisma.RegistryRecordWhereInput[] = [];
  if (!viewer.canViewAll) {
    const scope: Prisma.RegistryRecordWhereInput[] = [{ createdByUserId: viewer.userId }];
    if (viewer.canViewDepartment && viewer.departmentId) {
      scope.push({ departmentId: viewer.departmentId });
    }
    and.push({ OR: scope });
  }
  if (!viewer.canViewConfidential) {
    and.push({ OR: [{ confidentiality: "NORMAL" }, { createdByUserId: viewer.userId }] });
  }
  return { organizationId: viewer.organizationId, AND: and };
}

/** Same rule as `recordVisibilityWhere`, for a record already loaded. */
export function canSeeRecord(
  viewer: RegistryViewer,
  record: { organizationId: string; createdByUserId: string | null; departmentId: string | null; confidentiality: string },
): boolean {
  if (record.organizationId !== viewer.organizationId) return false;
  const own = record.createdByUserId === viewer.userId;
  if (!own && record.confidentiality !== "NORMAL" && !viewer.canViewConfidential) return false;
  if (own || viewer.canViewAll) return true;
  return viewer.canViewDepartment && viewer.departmentId !== null && record.departmentId === viewer.departmentId;
}

/**
 * Departmental issuance: a type limited to some departments can be issued
 * only by staff of those departments (or Registry administrators).
 */
export function canIssueType(
  viewer: RegistryViewer,
  type: { isActive: boolean; issuingDepartmentIds: string[]; sequenceId: string | null },
): boolean {
  if (!viewer.canGenerate || !type.isActive || !type.sequenceId) return false;
  if (type.issuingDepartmentIds.length === 0 || viewer.canManage) return true;
  return viewer.departmentId !== null && type.issuingDepartmentIds.includes(viewer.departmentId);
}

/** Editing particulars: registry.edit on a visible record, or its creator. */
export function canEditRecord(
  viewer: RegistryViewer,
  record: { createdByUserId: string | null; archivedAt: Date | null },
): boolean {
  if (record.archivedAt) return false;
  return viewer.canEdit || (viewer.canGenerate && record.createdByUserId === viewer.userId);
}
