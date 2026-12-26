import { requestCache } from "@/src/lib/request-memo";
import { notFound, redirect } from "next/navigation";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  DEFAULT_REGISTRY_SETTINGS,
  REGISTRY_SETTING_CODE,
  capabilityOn,
  type RegistryCapability,
  parseRegistrySettings,
  type LinkTargetType,
  type RegistrySettings,
} from "@/src/modules/registry/lib/registry-rules";
import { APP_TIME_ZONE } from "@/src/lib/today";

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
  canRegister: boolean;
  canReserve: boolean;
  canCorrect: boolean;
  canDelete: boolean;
  canRestore: boolean;
  canLegalHold: boolean;
  canImport: boolean;
  canViewAudit: boolean;
  /**
   * Which kinds of records the viewer may link to and see named in link
   * lists (from their module permissions). Missing means only other
   * references and departments.
   */
  linkTargets?: Partial<Record<LinkTargetType, boolean>>;
};

/** Whether the viewer may link to / see the names of this kind of record. */
export function canUseLinkTarget(viewer: RegistryViewer, type: LinkTargetType): boolean {
  if (type === "REGISTRY_RECORD" || type === "DEPARTMENT") return true;
  return Boolean(viewer.linkTargets?.[type]);
}

export const getRegistrySettings = requestCache(async (organizationId: string): Promise<RegistrySettings> => {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: REGISTRY_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return DEFAULT_REGISTRY_SETTINGS;
  return parseRegistrySettings(row.value);
});

/** The signed-in person's Registry rights; null when signed out. */
export const getRegistryViewer = requestCache(async (): Promise<RegistryViewer | null> => {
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
    timeZone: organization?.defaultTimeZone ?? APP_TIME_ZONE,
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
    canRegister: can("registry.register"),
    canReserve: can("registry.reserve"),
    canCorrect: can("registry.correct"),
    canDelete: can("registry.delete"),
    canRestore: can("registry.restore"),
    canLegalHold: can("registry.legal_hold"),
    canImport: can("registry.import"),
    canViewAudit: can("registry.audit.view"),
    linkTargets: {
      EMPLOYEE: can("people.directory.view") || can("people.manage"),
      CONTRACT: can("contracts.view") || can("contracts.manage") || can("people.manage"),
      ASSET: can("assets.view") || can("assets.manage"),
      PAY_RUN: can("payroll.view") || can("payroll.manage"),
      PAYROLL_RECURRING_ITEM: can("payroll.view") || can("payroll.manage"),
    },
  };
});

export function hasWorkspaceAccess(viewer: RegistryViewer): boolean {
  return viewer.canGenerate || viewer.canRegister || viewer.canViewDepartment || viewer.canViewAll || viewer.canManage;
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

/** Page guard for an optional part of the Registry: a 404 while it is switched off. */
export function requireCapability(viewer: RegistryViewer, capability: RegistryCapability): void {
  if (!capabilityOn(viewer.settings, capability)) notFound();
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
export function recordVisibilityWhere(
  viewer: RegistryViewer,
  options: { deleted?: boolean } = {},
): Prisma.RegistryRecordWhereInput {
  // Note: an empty `{}` inside OR does not mean "everything" to Prisma, so
  // the organisation-wide case adds no scope condition at all.
  // Records in the recycle bin are hidden everywhere except the bin itself,
  // which only people who can delete or restore may open.
  const and: Prisma.RegistryRecordWhereInput[] = [
    options.deleted ? { deletedAt: { not: null } } : { deletedAt: null },
  ];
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
  record: {
    organizationId: string;
    createdByUserId: string | null;
    departmentId: string | null;
    confidentiality: string;
    deletedAt?: Date | null;
  },
  options: { allowDeleted?: boolean } = {},
): boolean {
  if (record.organizationId !== viewer.organizationId) return false;
  if (record.deletedAt && !(options.allowDeleted && (viewer.canDelete || viewer.canRestore))) return false;
  const own = record.createdByUserId === viewer.userId;
  if (!own && record.confidentiality !== "NORMAL" && !viewer.canViewConfidential) return false;
  if (own || viewer.canViewAll) return true;
  return viewer.canViewDepartment && viewer.departmentId !== null && record.departmentId === viewer.departmentId;
}

/** Who a type is assigned to: departments, named people, or both. */
export type TypeAssignment = { issuingDepartmentIds: string[]; issuingUserIds?: string[] | null };

/**
 * Whether the viewer is one of the people a type is assigned to. A type
 * with no departments and no people is open to every issuer. Otherwise only
 * staff of its departments and the people named on it may use it, plus
 * Registry administrators (who set it up).
 */
export function isAssignedToType(viewer: RegistryViewer, type: TypeAssignment): boolean {
  const people = type.issuingUserIds ?? [];
  if (type.issuingDepartmentIds.length === 0 && people.length === 0) return true;
  if (viewer.canManage) return true;
  if (people.includes(viewer.userId)) return true;
  return viewer.departmentId !== null && type.issuingDepartmentIds.includes(viewer.departmentId);
}

/**
 * Issuing a reference: registry.generate on an active, numbered type that
 * is assigned to the viewer (see `isAssignedToType`).
 */
export function canIssueType(
  viewer: RegistryViewer,
  type: TypeAssignment & { isActive: boolean; sequenceId: string | null; issuerMode?: string },
): boolean {
  if (!viewer.canGenerate || !type.isActive || !type.sequenceId) return false;
  if ("issuerMode" in type && type.issuerMode === "EXTERNAL") return false;
  return isAssignedToType(viewer, type);
}

/** Editing particulars: registry.edit on a visible record, or its creator. */
export function canEditRecord(
  viewer: RegistryViewer,
  record: { createdByUserId: string | null; archivedAt: Date | null; deletedAt?: Date | null },
): boolean {
  if (record.archivedAt || record.deletedAt) return false;
  return viewer.canEdit || (viewer.canGenerate && record.createdByUserId === viewer.userId);
}

/**
 * Registering an existing or external number: registry.register (or
 * registry.manage). The departments and people on the type apply as for issuing.
 */
export function canRegisterType(
  viewer: RegistryViewer,
  type: TypeAssignment & { isActive: boolean },
): boolean {
  if (!(viewer.canRegister || viewer.canManage) || !type.isActive) return false;
  return isAssignedToType(viewer, type);
}

/** The recycle bin is for people who may delete or restore. */
export function canOpenRecycleBin(viewer: RegistryViewer): boolean {
  return viewer.canDelete || viewer.canRestore;
}
