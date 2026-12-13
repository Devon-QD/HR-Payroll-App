import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { boardOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

/**
 * Payroll → Board members (owner decision, 2 Dec 2026). Board members are
 * payroll-only payees (PAYE only): this is their home in the app. Read-only:
 * nothing here writes.
 */

export type BoardPayeStatus = "PAYE" | "PAYE_EXEMPT" | "NO_PROFILE";

export type BoardLastPayslip = {
  id: string;
  payRunId: string;
  runNumber: string;
  periodName: string;
  status: string;
  currency: string;
  grossPay: number;
  payeAmount: number;
  netPay: number;
};

export type BoardMemberRow = {
  employeeId: string;
  displayName: string;
  employmentStatus: string;
  /** Standing fee from the live engagement (contract base rate). */
  fee: number | null;
  currency: string | null;
  payFrequency: string | null;
  payeStatus: BoardPayeStatus;
  lastPayslip: BoardLastPayslip | null;
};

export type BoardMembersData = {
  rows: BoardMemberRow[];
  activeCount: number;
};

function displayName(employee: {
  firstName: string;
  lastName: string;
  preferredName: string | null;
}): string {
  return `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim();
}

function payeStatusOf(
  profile: { exemptFromPaye: boolean } | null,
): BoardPayeStatus {
  if (!profile) return "NO_PROFILE";
  return profile.exemptFromPaye ? "PAYE_EXEMPT" : "PAYE";
}

export function boardPayeStatusLabel(status: BoardPayeStatus): string {
  switch (status) {
    case "PAYE":
      return "PAYE";
    case "PAYE_EXEMPT":
      return "PAYE exempt";
    default:
      return "No payroll profile";
  }
}

const liveContractSelect = {
  where: { isCurrent: true, status: "ACTIVE" as const },
  orderBy: { startDate: "desc" as const },
  take: 1,
  select: {
    id: true,
    contractNumber: true,
    baseSalary: true,
    currency: true,
    startDate: true,
    endDate: true,
  },
};

const lastPayslipSelect = {
  where: { excludedAt: null },
  orderBy: [
    { payrollPeriod: { periodEnd: "desc" as const } },
    { createdAt: "desc" as const },
  ],
  take: 1,
  select: {
    id: true,
    payRunId: true,
    status: true,
    currency: true,
    grossPay: true,
    payeAmount: true,
    netPay: true,
    payRun: { select: { runNumber: true } },
    payrollPeriod: { select: { name: true } },
  },
};

type LastPayslipRow = {
  id: string;
  payRunId: string;
  status: string;
  currency: string;
  grossPay: { toString(): string };
  payeAmount: { toString(): string };
  netPay: { toString(): string };
  payRun: { runNumber: string };
  payrollPeriod: { name: string };
};

function toLastPayslip(row: LastPayslipRow | undefined): BoardLastPayslip | null {
  if (!row) return null;
  return {
    id: row.id,
    payRunId: row.payRunId,
    runNumber: row.payRun.runNumber,
    periodName: row.payrollPeriod.name,
    status: row.status,
    currency: row.currency,
    grossPay: Number(row.grossPay.toString()),
    payeAmount: Number(row.payeAmount.toString()),
    netPay: Number(row.netPay.toString()),
  };
}

export async function getBoardMembers(): Promise<BoardMembersData> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { rows: [], activeCount: 0 };
  }

  const employees = await prisma.employee.findMany({
    where: {
      organizationId,
      isArchived: false,
      ...boardOnlyEmployeeWhere(),
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employmentStatus: true,
      payrollProfile: {
        select: { exemptFromPaye: true, payFrequency: true },
      },
      contracts: liveContractSelect,
      payslips: lastPayslipSelect,
    },
  });

  const rows: BoardMemberRow[] = employees.map((employee) => {
    const contract = employee.contracts[0];
    return {
      employeeId: employee.id,
      displayName: displayName(employee),
      employmentStatus: employee.employmentStatus,
      fee: contract?.baseSalary ? Number(contract.baseSalary.toString()) : null,
      currency: contract?.currency ?? null,
      payFrequency: employee.payrollProfile?.payFrequency ?? null,
      payeStatus: payeStatusOf(employee.payrollProfile),
      lastPayslip: toLastPayslip(employee.payslips[0]),
    };
  });

  return {
    rows,
    activeCount: rows.filter((row) =>
      ["ACTIVE", "ON_LEAVE"].includes(row.employmentStatus),
    ).length,
  };
}

export type BoardMemberPayslipRow = {
  id: string;
  payRunId: string;
  runNumber: string;
  runKind: string;
  periodName: string;
  periodEnd: string;
  status: string;
  currency: string;
  grossPay: number;
  payeAmount: number;
  netPay: number;
};

export type BoardMemberRecord = {
  id: string;
  displayName: string;
  firstName: string;
  lastName: string;
  employmentStatus: string;
  appointedOn: string;
  workEmail: string | null;
  personalEmail: string | null;
  phone: string | null;
  birNumber: string | null;
  bank: {
    bankName: string;
    lastFour: string;
    accountType: string;
    isVerified: boolean;
  } | null;
  payrollProfile: {
    payFrequency: string;
    paymentMethod: string;
    exemptFromPaye: boolean;
    exemptFromNis: boolean;
    exemptFromHealthSurcharge: boolean;
  } | null;
  payeStatus: BoardPayeStatus;
  engagement: {
    id: string;
    contractNumber: string | null;
    fee: number | null;
    currency: string;
    startDate: string;
    endDate: string | null;
  } | null;
  payslips: BoardMemberPayslipRow[];
};

function isoDate(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** One Board member's payroll record. Null for anyone who is not Board. */
export async function getBoardMemberRecord(
  employeeId: string,
): Promise<BoardMemberRecord | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;

  const employee = await prisma.employee.findFirst({
    where: {
      id: employeeId,
      organizationId,
      ...boardOnlyEmployeeWhere(),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employmentStatus: true,
      hireDate: true,
      workEmail: true,
      personalEmail: true,
      phone: true,
      birNumber: true,
      payrollProfile: {
        select: {
          payFrequency: true,
          paymentMethod: true,
          exemptFromPaye: true,
          exemptFromNis: true,
          exemptFromHealthSurcharge: true,
        },
      },
      bankAccounts: {
        where: { isActive: true, archivedAt: null, isPayrollEnabled: true },
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
        take: 1,
        select: {
          bankName: true,
          accountNumberLastFour: true,
          accountType: true,
          isVerified: true,
        },
      },
      contracts: liveContractSelect,
      payslips: {
        where: { excludedAt: null },
        orderBy: [
          { payrollPeriod: { periodEnd: "desc" } },
          { createdAt: "desc" },
        ],
        take: 60,
        select: {
          id: true,
          payRunId: true,
          status: true,
          currency: true,
          grossPay: true,
          payeAmount: true,
          netPay: true,
          payRun: { select: { runNumber: true, runKind: true } },
          payrollPeriod: { select: { name: true, periodEnd: true } },
        },
      },
    },
  });

  if (!employee) return null;

  const bank = employee.bankAccounts[0];
  const contract = employee.contracts[0];

  return {
    id: employee.id,
    displayName: displayName(employee),
    firstName: employee.firstName,
    lastName: employee.lastName,
    employmentStatus: employee.employmentStatus,
    appointedOn: employee.hireDate.toISOString().slice(0, 10),
    workEmail: employee.workEmail,
    personalEmail: employee.personalEmail,
    phone: employee.phone,
    birNumber: employee.birNumber,
    bank: bank
      ? {
          bankName: bank.bankName,
          lastFour: bank.accountNumberLastFour,
          accountType: bank.accountType,
          isVerified: bank.isVerified,
        }
      : null,
    payrollProfile: employee.payrollProfile,
    payeStatus: payeStatusOf(employee.payrollProfile),
    engagement: contract
      ? {
          id: contract.id,
          contractNumber: contract.contractNumber,
          fee: contract.baseSalary ? Number(contract.baseSalary.toString()) : null,
          currency: contract.currency,
          startDate: contract.startDate.toISOString().slice(0, 10),
          endDate: isoDate(contract.endDate),
        }
      : null,
    payslips: employee.payslips.map((row) => ({
      id: row.id,
      payRunId: row.payRunId,
      runNumber: row.payRun.runNumber,
      runKind: row.payRun.runKind,
      periodName: row.payrollPeriod.name,
      periodEnd: row.payrollPeriod.periodEnd.toISOString().slice(0, 10),
      status: row.status,
      currency: row.currency,
      grossPay: Number(row.grossPay.toString()),
      payeAmount: Number(row.payeAmount.toString()),
      netPay: Number(row.netPay.toString()),
    })),
  };
}
