import { EmploymentType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { humanizeEnum } from "@/src/lib/format";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type { ConditionList } from "@/src/modules/hr/lib/lifecycle-task-conditions";

export type ConditionOptions = Record<ConditionList, { id: string; name: string }[]>;

/** What a task can be limited to, and who a template can be tried on. */
export async function getTemplateFormOptions(organizationId: string): Promise<{ conditions: ConditionOptions; people: { id: string; name: string }[] }> {
  const [departments, positions, locations, people] = await Promise.all([
    prisma.department.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.position.findMany({ where: { isActive: true, department: { organizationId } }, select: { id: true, title: true, department: { select: { name: true } } }, orderBy: { title: "asc" } }),
    prisma.location.findMany({ where: { organizationId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.employee.findMany({ where: { organizationId, isArchived: false, deletedAt: null, AND: staffOnlyEmployeeWhere() }, select: { id: true, firstName: true, lastName: true, employeeNumber: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
  ]);
  return {
    conditions: {
      employmentTypes: Object.values(EmploymentType).map((t) => ({ id: t, name: humanizeEnum(t) })),
      departmentIds: departments,
      positionIds: positions.map((p) => ({ id: p.id, name: `${p.title} (${p.department.name})` })),
      locationIds: locations,
    },
    people: people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName} (${p.employeeNumber})` })),
  };
}
