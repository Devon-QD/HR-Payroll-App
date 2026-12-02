import { todayIsoDate } from "@/src/lib/today";
import { prisma } from "@/lib/prisma";
import {
  EmploymentContractStatus,
  type EmploymentContractType,
} from "@/generated/prisma/client";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type ContractTypeMixBreakdownRow = {
  contractType: EmploymentContractType;
  label: string;
  count: number;
  percent: number;
  fte: number;
};

export type ContractTypeMixEmployeeRow = {
  contractId: string;
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  jobTitle: string;
  contractType: EmploymentContractType;
  contractTypeLabel: string;
  status: string;
  startDate: string;
  endDate: string | null;
  fte: string | null;
};

export type ContractTypeMixReport = {
  asOf: string;
  summary: {
    total: number;
    fte: number;
    typesInUse: number;
  };
  byType: ContractTypeMixBreakdownRow[];
  rows: ContractTypeMixEmployeeRow[];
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

/** Mix of current employment contracts by contract type. */
export async function getContractTypeMixReport(): Promise<ContractTypeMixReport> {
  const asOf = todayIsoDate();

  const contracts = await prisma.employmentContract.findMany({
    where: {
      isCurrent: true,
      status: {
        in: [
          EmploymentContractStatus.ACTIVE,
          EmploymentContractStatus.AWAITING_SIGNATURE,
          EmploymentContractStatus.APPROVED,
        ],
      },
      employee: { isArchived: false, ...staffOnlyEmployeeWhere() },
    },
    orderBy: [
      { contractType: "asc" },
      { employee: { lastName: "asc" } },
      { employee: { firstName: "asc" } },
    ],
    select: {
      id: true,
      contractType: true,
      status: true,
      startDate: true,
      endDate: true,
      jobTitle: true,
      fte: true,
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          department: { select: { name: true } },
        },
      },
      department: { select: { name: true } },
    },
  });

  const typeMap = new Map<
    EmploymentContractType,
    { count: number; fte: number }
  >();
  let fteTotal = 0;

  const rows: ContractTypeMixEmployeeRow[] = contracts.map((contract) => {
    const fte = parseFte(contract.fte);
    fteTotal += fte;

    const existing = typeMap.get(contract.contractType);
    if (existing) {
      existing.count += 1;
      existing.fte += fte;
    } else {
      typeMap.set(contract.contractType, { count: 1, fte });
    }

    return {
      contractId: contract.id,
      employeeId: contract.employee.id,
      employeeNumber: contract.employee.employeeNumber,
      displayName:
        `${contract.employee.firstName} ${contract.employee.lastName}`.trim(),
      departmentName:
        contract.department?.name ?? contract.employee.department?.name ?? null,
      jobTitle: contract.jobTitle,
      contractType: contract.contractType,
      contractTypeLabel: enumLabel(contract.contractType),
      status: enumLabel(contract.status),
      startDate: contract.startDate.toISOString().slice(0, 10),
      endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
      fte: contract.fte?.toString() ?? null,
    };
  });

  const total = rows.length;
  const byType: ContractTypeMixBreakdownRow[] = [...typeMap.entries()]
    .map(([contractType, stats]) => ({
      contractType,
      label: enumLabel(contractType),
      count: stats.count,
      percent:
        total === 0 ? 0 : Math.round((stats.count / total) * 1000) / 10,
      fte: Math.round(stats.fte * 100) / 100,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return {
    asOf,
    summary: {
      total,
      fte: Math.round(fteTotal * 100) / 100,
      typesInUse: byType.length,
    },
    byType,
    rows,
  };
}
