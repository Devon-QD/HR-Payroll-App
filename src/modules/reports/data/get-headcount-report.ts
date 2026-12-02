import { todayIsoDate } from "@/src/lib/today";
import { prisma } from "@/lib/prisma";
import {
  EmploymentStatus,
  type EmploymentContractType,
  type EmploymentType,
  type WorkforceCategory,
} from "@/generated/prisma/client";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

const HEADCOUNT_STATUSES = [
  EmploymentStatus.ACTIVE,
  EmploymentStatus.ON_LEAVE,
  EmploymentStatus.SUSPENDED,
] as const;

export type HeadcountEmployeeRow = {
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  positionTitle: string | null;
  employmentStatus: EmploymentStatus;
  workforceCategory: WorkforceCategory;
  employmentType: EmploymentType;
  hireDate: string;
  contractType: EmploymentContractType | null;
  fte: string | null;
};

export type HeadcountDepartmentRow = {
  departmentId: string | null;
  departmentName: string;
  count: number;
  active: number;
  onLeave: number;
  suspended: number;
  fte: number;
};

export type HeadcountBreakdownRow = {
  key: string;
  label: string;
  count: number;
};

export type HeadcountReport = {
  asOf: string;
  summary: {
    total: number;
    active: number;
    onLeave: number;
    suspended: number;
    fte: number;
  };
  byDepartment: HeadcountDepartmentRow[];
  byWorkforceCategory: HeadcountBreakdownRow[];
  byEmploymentStatus: HeadcountBreakdownRow[];
  rows: HeadcountEmployeeRow[];
};

function enumLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function parseFte(value: { toString(): string } | null | undefined): number {
  if (value == null) return 1;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** Current workforce headcount for non-archived employees in active statuses. */
export async function getHeadcountReport(): Promise<HeadcountReport> {
  const asOf = todayIsoDate();

  const employees = await prisma.employee.findMany({
    where: {
      isArchived: false,
      employmentStatus: { in: [...HEADCOUNT_STATUSES] },
      // Board members are payroll-only and not part of HR headcount.
      ...staffOnlyEmployeeWhere(),
    },
    orderBy: [
      { department: { name: "asc" } },
      { lastName: "asc" },
      { firstName: "asc" },
    ],
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      employmentStatus: true,
      workforceCategory: true,
      employmentType: true,
      hireDate: true,
      department: { select: { id: true, name: true } },
      position: { select: { title: true } },
      contracts: {
        where: { isCurrent: true },
        take: 1,
        select: {
          contractType: true,
          fte: true,
          jobTitle: true,
        },
      },
    },
  });

  const departmentMap = new Map<string, HeadcountDepartmentRow>();
  const categoryMap = new Map<string, number>();
  const statusMap = new Map<string, number>();

  let active = 0;
  let onLeave = 0;
  let suspended = 0;
  let fteTotal = 0;

  const rows: HeadcountEmployeeRow[] = employees.map((employee) => {
    const current = employee.contracts[0] ?? null;
    const fte = parseFte(current?.fte);
    fteTotal += fte;

    if (employee.employmentStatus === EmploymentStatus.ACTIVE) active += 1;
    else if (employee.employmentStatus === EmploymentStatus.ON_LEAVE) onLeave += 1;
    else if (employee.employmentStatus === EmploymentStatus.SUSPENDED) {
      suspended += 1;
    }

    const departmentKey = employee.department?.id ?? "__none__";
    const departmentName = employee.department?.name ?? "Unassigned";
    const existing = departmentMap.get(departmentKey);
    if (existing) {
      existing.count += 1;
      existing.fte += fte;
      if (employee.employmentStatus === EmploymentStatus.ACTIVE) existing.active += 1;
      if (employee.employmentStatus === EmploymentStatus.ON_LEAVE) {
        existing.onLeave += 1;
      }
      if (employee.employmentStatus === EmploymentStatus.SUSPENDED) {
        existing.suspended += 1;
      }
    } else {
      departmentMap.set(departmentKey, {
        departmentId: employee.department?.id ?? null,
        departmentName,
        count: 1,
        active:
          employee.employmentStatus === EmploymentStatus.ACTIVE ? 1 : 0,
        onLeave:
          employee.employmentStatus === EmploymentStatus.ON_LEAVE ? 1 : 0,
        suspended:
          employee.employmentStatus === EmploymentStatus.SUSPENDED ? 1 : 0,
        fte,
      });
    }

    categoryMap.set(
      employee.workforceCategory,
      (categoryMap.get(employee.workforceCategory) ?? 0) + 1,
    );
    statusMap.set(
      employee.employmentStatus,
      (statusMap.get(employee.employmentStatus) ?? 0) + 1,
    );

    return {
      employeeId: employee.id,
      employeeNumber: employee.employeeNumber,
      displayName: `${employee.firstName} ${employee.lastName}`.trim(),
      departmentName: employee.department?.name ?? null,
      positionTitle: employee.position?.title ?? current?.jobTitle ?? null,
      employmentStatus: employee.employmentStatus,
      workforceCategory: employee.workforceCategory,
      employmentType: employee.employmentType,
      hireDate: employee.hireDate.toISOString().slice(0, 10),
      contractType: current?.contractType ?? null,
      fte: current?.fte?.toString() ?? null,
    };
  });

  const byDepartment = [...departmentMap.values()].sort((a, b) =>
    a.departmentName.localeCompare(b.departmentName),
  );

  const byWorkforceCategory = [...categoryMap.entries()]
    .map(([key, count]) => ({ key, label: enumLabel(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const byEmploymentStatus = [...statusMap.entries()]
    .map(([key, count]) => ({ key, label: enumLabel(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return {
    asOf,
    summary: {
      total: rows.length,
      active,
      onLeave,
      suspended,
      fte: Math.round(fteTotal * 100) / 100,
    },
    byDepartment,
    byWorkforceCategory,
    byEmploymentStatus,
    rows,
  };
}
