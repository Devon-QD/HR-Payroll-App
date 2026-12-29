"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireCapability } from "@/src/modules/auth/data/get-user-capabilities";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  DEPARTMENT_ASSET_ROLE_LABELS,
  isDepartmentAssetRole,
} from "@/src/modules/assets/lib/department-tree";

export type DepartmentRoleFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

const DEPARTMENTS_PATH = "/assets/departments";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function dateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const fail = (message: string): DepartmentRoleFormState => ({ status: "error", message });

/**
 * Custodians decide who answers for a department's assets, so only someone
 * who manages asset permissions organisation-wide may set them (as with
 * management group members).
 */
async function requireRoleActor() {
  if (!(await isFeatureEnabled("assets"))) {
    return { ok: false as const, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }
  try {
    await requireCapability();
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "Sign in again to continue." };
  }
  const access = await getAssetAccess();
  if (!access || !access.canEverywhere("manage_permissions")) {
    return { ok: false as const, message: "You don't have access to do this. Ask an administrator if you need it." };
  }
  return { ok: true as const, userId: access.capabilities.userId, organizationId: access.organizationId };
}

const currentRoleWhere = (now: Date) => ({
  endedAt: null,
  effectiveFrom: { lte: now },
  OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
});

/** Name an employee as custodian, alternate, or the day-to-day or technical contact. A record only: it gives no access. */
export async function addDepartmentAssetRole(
  _previous: DepartmentRoleFormState,
  formData: FormData,
): Promise<DepartmentRoleFormState> {
  const actor = await requireRoleActor();
  if (!actor.ok) return fail(actor.message);
  const departmentId = text(formData, "departmentId");
  const employeeId = text(formData, "employeeId");
  const role = text(formData, "role");
  const note = text(formData, "note") || null;
  const untilRaw = text(formData, "effectiveUntil");
  const effectiveUntil = untilRaw ? dateOnly(untilRaw) : null;
  if (!isDepartmentAssetRole(role)) return fail("Choose what they are the contact for.");
  if (untilRaw && (!effectiveUntil || effectiveUntil <= new Date())) {
    return fail("The end date must be a future date (YYYY-MM-DD).");
  }
  const now = new Date();
  const [department, employee, sameRole, otherCustodian] = await Promise.all([
    prisma.department.findFirst({
      where: { id: departmentId, organizationId: actor.organizationId, isActive: true },
      select: { id: true, name: true },
    }),
    prisma.employee.findFirst({
      where: {
        id: employeeId,
        organizationId: actor.organizationId,
        isArchived: false,
        employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
        ...staffOnlyEmployeeWhere(),
      },
      select: { id: true, firstName: true, lastName: true },
    }),
    prisma.departmentAssetRole.count({ where: { departmentId, employeeId, role, ...currentRoleWhere(now) } }),
    role === "CUSTODIAN"
      ? prisma.departmentAssetRole.count({ where: { departmentId, role, ...currentRoleWhere(now) } })
      : Promise.resolve(0),
  ]);
  if (!department) return fail("That department was not found or is inactive.");
  if (!employee) return fail("Choose a current employee.");
  if (sameRole > 0) return fail("That person is already this contact here.");
  if (otherCustodian > 0) {
    return fail("This department already has a custodian. End that contact first, or add an alternate.");
  }

  const audit = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const created = await tx.departmentAssetRole.create({
      data: { departmentId, employeeId, role, effectiveUntil, note, createdByUserId: actor.userId },
    });
    await tx.auditEvent.create({
      data: {
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: "assets",
        action: "DEPARTMENT_ASSET_ROLE_ADDED",
        entityType: "DepartmentAssetRole",
        entityId: created.id,
        description: `${DEPARTMENT_ASSET_ROLE_LABELS[role]} for ${department.name}: ${employee.firstName} ${employee.lastName}.`,
        newValues: { departmentId, employeeId, role, effectiveUntil: effectiveUntil?.toISOString() ?? null, note },
        ...audit,
      },
    });
  });
  revalidatePath(DEPARTMENTS_PATH);
  revalidatePath(`${DEPARTMENTS_PATH}/${departmentId}`);
  return { status: "success", message: "Contact added." };
}

/** End a role. The row stays as history. */
export async function endDepartmentAssetRole(
  _previous: DepartmentRoleFormState,
  formData: FormData,
): Promise<DepartmentRoleFormState> {
  const actor = await requireRoleActor();
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "roleId");
  const reason = text(formData, "reason");
  if (reason.length < 3) return fail("Add a short reason.");
  const row = await prisma.departmentAssetRole.findFirst({
    where: { id, endedAt: null, department: { organizationId: actor.organizationId } },
    select: { id: true, departmentId: true, employeeId: true, role: true, department: { select: { name: true } } },
  });
  if (!row) return fail("We couldn't find this contact. It may have been deleted — refresh the page.");
  const now = new Date();
  const audit = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.departmentAssetRole.update({
      where: { id },
      data: { endedAt: now, endedByUserId: actor.userId, endReason: reason },
    });
    await tx.auditEvent.create({
      data: {
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: "assets",
        action: "DEPARTMENT_ASSET_ROLE_ENDED",
        entityType: "DepartmentAssetRole",
        entityId: id,
        description: `Ended an asset contact for ${row.department.name}.`,
        oldValues: { departmentId: row.departmentId, employeeId: row.employeeId, role: row.role },
        newValues: { endedAt: now.toISOString(), reason },
        ...audit,
      },
    });
  });
  revalidatePath(DEPARTMENTS_PATH);
  revalidatePath(`${DEPARTMENTS_PATH}/${row.departmentId}`);
  return { status: "success", message: "Contact ended." };
}
