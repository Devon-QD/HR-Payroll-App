import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  departmentParentBlocker,
  isDepartmentKind,
} from "@/src/modules/assets/lib/department-tree";

/**
 * Department hierarchy fields (asset platform slice 1d) on the HR department
 * form. A form that does not send a field (an inline "new department" from a
 * position, an older client) leaves that field as it is.
 */
export type DepartmentStructureValues = {
  parentId?: string | null;
  kind?: string | null;
  costCentre?: string | null;
  budgetRef?: string | null;
  managerPositionId?: string | null;
  /** Who's Out team cover: people who must be at work. Null = not set. */
  minimumOnDuty?: number | null;
};

function optional(formData: FormData, key: string): string | null | undefined {
  if (!formData.has(key)) return undefined;
  const value = formData.get(key);
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > 0 ? text : null;
}

export async function parseDepartmentStructure(
  formData: FormData,
  organizationId: string,
  /** Null when creating. */
  departmentId: string | null,
): Promise<{ ok: true; values: DepartmentStructureValues } | { ok: false; message: string }> {
  const values: DepartmentStructureValues = {
    parentId: optional(formData, "parentId"),
    kind: optional(formData, "kind"),
    costCentre: optional(formData, "costCentre"),
    budgetRef: optional(formData, "budgetRef"),
    managerPositionId: optional(formData, "managerPositionId"),
  };

  const minimumText = optional(formData, "minimumOnDuty");
  if (minimumText !== undefined) {
    if (minimumText === null) {
      values.minimumOnDuty = null;
    } else if (/^\d{1,4}$/.test(minimumText)) {
      values.minimumOnDuty = Number(minimumText);
    } else {
      return { ok: false, message: "Minimum at work must be a whole number, such as 3." };
    }
  }

  if (values.kind && !isDepartmentKind(values.kind)) {
    return { ok: false, message: "Choose a department type from the list." };
  }
  if ((values.costCentre?.length ?? 0) > 40 || (values.budgetRef?.length ?? 0) > 40) {
    return { ok: false, message: "Cost centre and budget reference are limited to 40 characters." };
  }

  if (values.parentId) {
    const nodes = await prisma.department.findMany({
      where: { organizationId },
      select: { id: true, parentId: true, name: true, code: true, kind: true, isActive: true },
    });
    const current = departmentId ? nodes.find((n) => n.id === departmentId) : null;
    // An unchanged parent may stay even if it was deactivated since.
    if (!current || current.parentId !== values.parentId) {
      const blocker = departmentParentBlocker(departmentId, values.parentId, nodes);
      if (blocker) return { ok: false, message: blocker };
    }
  }

  if (values.managerPositionId) {
    const found = await prisma.position.count({
      where: { id: values.managerPositionId, department: { organizationId } },
    });
    if (found === 0) return { ok: false, message: "Choose the head position from the list." };
  }

  return { ok: true, values };
}

/**
 * Keep a department's earlier name and code when either changes. The first
 * change also records the name it had since it was created.
 */
export async function recordDepartmentRename(
  tx: Prisma.TransactionClient,
  input: {
    departmentId: string;
    createdAt: Date;
    before: { name: string; code: string | null };
    after: { name: string; code: string | null };
    userId: string | null;
    at?: Date;
  },
): Promise<void> {
  if (input.before.name === input.after.name && input.before.code === input.after.code) return;
  const at = input.at ?? new Date();
  const history = await tx.departmentName.count({ where: { departmentId: input.departmentId } });
  if (history === 0) {
    await tx.departmentName.create({
      data: {
        departmentId: input.departmentId,
        name: input.before.name,
        code: input.before.code,
        effectiveFrom: input.createdAt < at ? input.createdAt : at,
        effectiveUntil: at,
        createdByUserId: input.userId,
      },
    });
  } else {
    await tx.departmentName.updateMany({
      where: { departmentId: input.departmentId, effectiveUntil: null },
      data: { effectiveUntil: at },
    });
  }
  await tx.departmentName.create({
    data: {
      departmentId: input.departmentId,
      name: input.after.name,
      code: input.after.code,
      effectiveFrom: at,
      createdByUserId: input.userId,
    },
  });
}

/** Departments and positions for the structure fields on the department form. */
export async function getDepartmentStructureOptions(organizationId: string): Promise<{
  departments: Array<{ id: string; parentId: string | null; name: string; isActive: boolean }>;
  positions: Array<{ id: string; label: string }>;
}> {
  const [departments, positions] = await Promise.all([
    prisma.department.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, parentId: true, name: true, isActive: true },
    }),
    prisma.position.findMany({
      where: { isActive: true, department: { organizationId } },
      orderBy: [{ department: { name: "asc" } }, { title: "asc" }],
      select: { id: true, title: true, department: { select: { name: true } } },
    }),
  ]);
  return {
    departments,
    positions: positions.map((p) => ({ id: p.id, label: `${p.title} — ${p.department.name}` })),
  };
}
