import {
  LeaveBalanceTransactionType,
  Prisma,
  type EmploymentType,
  type LeaveYearBasis as PrismaLeaveYearBasis,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  completedServiceMonths,
  selectGrantRules,
} from "@/src/modules/hr/lib/contract-leave-entitlement";
import { entitlementOverridesFromContractFields } from "@/src/modules/hr/lib/contract-leave-overrides";
import {
  contractYearGrant,
  leaveKind,
  type ContractYearRowDays,
} from "@/src/modules/hr/lib/contract-year-leave";
import { usesUpfrontEntitlementGrant } from "@/src/modules/hr/lib/leave-accrual";
import { isHrManagedWorkforce } from "@/src/modules/hr/lib/hr-managed-workforce";
import {
  contractYearIndex,
  cycleEntitlementDays,
  isLeaveYearBasis,
  LEAVE_YEAR_SETTING_CODE,
  parseLeaveYearSettings,
  planLeaveCycles,
  resolveLeaveYearBasis,
  usesRollingLeaveCycles,
  utcDay,
  type LeaveYearBasis,
} from "@/src/modules/hr/lib/leave-year";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

type DbClient = Prisma.TransactionClient | typeof prisma;

export type LeaveCycleMode =
  | { mode: "single" }
  | { mode: "rolling"; basis: LeaveYearBasis };

export type RollingCycleContract = {
  id: string;
  employeeId: string;
  startDate: Date;
  endDate: Date | null;
  employee: {
    organizationId: string;
    employmentType: EmploymentType | null;
    hireDate: Date | null;
  };
};

export type ExistingCycleRow = {
  leaveTypeId: string;
  cycleStart: Date;
  cycleEnd: Date;
  leaveYearBasis: string | null;
};

/** Organisation leave year (DomainSetting `leave.year`); default contract period. */
export async function loadOrganizationLeaveYearBasis(
  db: DbClient,
  organizationId: string,
): Promise<LeaveYearBasis> {
  const row = await db.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: LEAVE_YEAR_SETTING_CODE,
      },
    },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") {
    return parseLeaveYearSettings(null).basis;
  }
  return parseLeaveYearSettings(row.value).basis;
}

/**
 * How one leave type's cycles are cut for one contract. A contract keeps the
 * leave year its balances were first created with, so changing the setting
 * never rewrites anyone's existing cycles:
 * - rows cut by a leave year → keep rolling with that leave year;
 * - original contract-period rows on a fixed-term contract → single cycle,
 *   exactly as before;
 * - no rows yet → today's setting (type override, else organisation).
 */
export function resolveContractLeaveCycleMode(input: {
  contractEnd: Date | null;
  organizationBasis: LeaveYearBasis;
  leaveTypeBasis: string | null | undefined;
  existingRows: ExistingCycleRow[];
}): LeaveCycleMode {
  const latestWithBasis = [...input.existingRows]
    .filter((row) => isLeaveYearBasis(row.leaveYearBasis))
    .sort((a, b) => b.cycleStart.getTime() - a.cycleStart.getTime())[0];

  if (latestWithBasis && isLeaveYearBasis(latestWithBasis.leaveYearBasis)) {
    return { mode: "rolling", basis: latestWithBasis.leaveYearBasis };
  }

  if (input.contractEnd && input.existingRows.length > 0) {
    return { mode: "single" };
  }

  const basis = resolveLeaveYearBasis(
    input.organizationBasis,
    input.leaveTypeBasis,
  );
  return usesRollingLeaveCycles(basis, input.contractEnd)
    ? { mode: "rolling", basis }
    : { mode: "single" };
}

function overlaps(
  row: { cycleStart: Date; cycleEnd: Date },
  cycle: { start: Date; end: Date },
): boolean {
  return (
    utcDay(row.cycleStart).getTime() <= cycle.end.getTime() &&
    utcDay(row.cycleEnd).getTime() >= cycle.start.getTime()
  );
}

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export type RollingLeaveType = {
  id: string;
  code: string;
  name: string;
  category: string;
  basis: LeaveYearBasis;
};

/**
 * Create the leave-year cycles that are due (the first one, then each year
 * that has started by `asOf`) for the given leave types. Only ever creates
 * missing cycles: an existing row — or any row overlapping the new window,
 * such as a hand-entered one — is never changed.
 */
export async function createRollingLeaveCycles(
  db: DbClient,
  input: {
    contract: RollingCycleContract;
    leaveTypes: RollingLeaveType[];
    existingRows: ExistingCycleRow[];
    /** Contract overrides by upper-case code (per leave year, not pro-rated). */
    overrides: Map<string, number>;
    asOf: Date;
    createdByUserId?: string | null;
    /** Contract leave-year rows (allowance per contract year). */
    yearRows?: ContractYearRowDays[];
  },
): Promise<{ created: number }> {
  if (input.leaveTypes.length === 0) {
    return { created: 0 };
  }

  const { contract } = input;
  const rules = await db.leaveEntitlementRule.findMany({
    where: {
      organizationId: contract.employee.organizationId,
      isActive: true,
      leaveTypeId: { in: input.leaveTypes.map((type) => type.id) },
      OR: [
        { employmentType: null },
        ...(contract.employee.employmentType
          ? [{ employmentType: contract.employee.employmentType }]
          : []),
      ],
    },
    orderBy: [{ priority: "desc" }, { minimumServiceMonths: "desc" }],
    select: {
      id: true,
      leaveTypeId: true,
      annualEntitlement: true,
      accrualMethod: true,
      prorateFirstYear: true,
      prorateFinalYear: true,
      minimumServiceMonths: true,
      maximumServiceMonths: true,
      effectiveFrom: true,
      effectiveTo: true,
    },
  });

  let created = 0;

  for (const leaveType of input.leaveTypes) {
    const rows = input.existingRows.filter(
      (row) => row.leaveTypeId === leaveType.id,
    );
    const cycles = planLeaveCycles({
      basis: leaveType.basis,
      contractStart: contract.startDate,
      contractEnd: contract.endDate,
      hireDate: contract.employee.hireDate,
      through: input.asOf,
    });

    const upper = leaveType.code.toUpperCase();
    const overrideDays =
      input.overrides.get(upper) ??
      (leaveType.category === "PERSONAL"
        ? (input.overrides.get("PERSONAL") ?? input.overrides.get("PERS"))
        : undefined);

    for (const cycle of cycles) {
      if (rows.some((row) => overlaps(row, cycle))) {
        continue;
      }

      const cycleStartTime = cycle.start.getTime();
      const effective = rules.filter(
        (rule) =>
          rule.leaveTypeId === leaveType.id &&
          utcDay(rule.effectiveFrom).getTime() <= cycleStartTime &&
          (rule.effectiveTo == null ||
            utcDay(rule.effectiveTo).getTime() >= cycleStartTime),
      );
      // Tenure at the start of this leave year (rules can step up with service).
      const serviceMonths = contract.employee.hireDate
        ? completedServiceMonths(contract.employee.hireDate, cycle.start)
        : null;
      const rule = selectGrantRules(effective, serviceMonths)[0];

      const isContractYear = leaveType.basis === "CONTRACT_YEAR";
      const yearIndex = contractYearIndex(contract.startDate, cycle.start);
      // Contract years: the contract's leave-year row for that year, else its
      // per-year days, else the rule (a part last year pro-rated).
      const contractYear = isContractYear
        ? contractYearGrant({
            kind: leaveKind(leaveType),
            cycle,
            yearRow: input.yearRows?.find((row) => row.yearIndex === yearIndex),
            contractDays: overrideDays,
            rule: rule
              ? {
                  annualEntitlement: Number(rule.annualEntitlement.toString()),
                  prorateFirstYear: rule.prorateFirstYear,
                  prorateFinalYear: rule.prorateFinalYear,
                  upfront: usesUpfrontEntitlementGrant(rule.accrualMethod),
                }
              : null,
          })
        : null;

      if (isContractYear ? !contractYear : overrideDays === undefined && !rule) {
        continue;
      }

      const entitlementDays = contractYear
        ? contractYear.days
        : overrideDays !== undefined
          ? overrideDays
          : rule && usesUpfrontEntitlementGrant(rule.accrualMethod)
            ? cycleEntitlementDays({
                annualEntitlement: rule.annualEntitlement.toString(),
                cycle,
                prorateFirstYear: rule.prorateFirstYear,
                prorateFinalYear: rule.prorateFinalYear,
              })
            : 0;
      const entitlement = new Prisma.Decimal(entitlementDays);

      const write = async (tx: Prisma.TransactionClient) => {
        const duplicate = await tx.employeeLeaveBalance.findFirst({
          where: {
            contractId: contract.id,
            leaveTypeId: leaveType.id,
            cycleStart: { lte: cycle.end },
            cycleEnd: { gte: cycle.start },
            supersededAt: null,
          },
          select: { id: true },
        });
        if (duplicate) {
          return false;
        }

        const balance = await tx.employeeLeaveBalance.create({
          data: {
            employeeId: contract.employeeId,
            contractId: contract.id,
            leaveTypeId: leaveType.id,
            cycleStart: cycle.start,
            cycleEnd: cycle.end,
            entitlement,
            availableBalance: entitlement,
            leaveYearBasis: leaveType.basis as PrismaLeaveYearBasis,
            lastCalculatedAt: new Date(),
          },
        });

        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId: contract.employeeId,
            contractId: contract.id,
            leaveTypeId: leaveType.id,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.ENTITLEMENT,
            quantity: entitlement,
            balanceBefore: new Prisma.Decimal(0),
            balanceAfter: entitlement,
            effectiveDate: cycle.start,
            referenceType: "EMPLOYMENT_CONTRACT",
            referenceId: contract.id,
            description:
              `${leaveType.name} entitlement for ` +
              (isContractYear ? `contract year ${yearIndex}, ` : "leave year ") +
              `${isoDay(cycle.start)} to ${isoDay(cycle.end)}` +
              (cycle.partialStart || cycle.partialEnd ? " (part year)." : "."),
            createdByUserId: input.createdByUserId ?? null,
          },
        });
        return true;
      };

      const wrote =
        "$transaction" in db
          ? await db.$transaction(write)
          : await write(db);

      if (wrote) {
        created += 1;
        rows.push({
          leaveTypeId: leaveType.id,
          cycleStart: cycle.start,
          cycleEnd: cycle.end,
          leaveYearBasis: leaveType.basis,
        });
      }
    }
  }

  return { created };
}

export type RollLeaveCyclesResult = {
  contracts: number;
  created: number;
  errors: string[];
};

/**
 * Scheduled: open each new leave year for live contracts that use leave years
 * (every open-ended contract, and fixed-term contracts on a calendar or
 * anniversary leave year). Runs before the carry-forward job so the year
 * that just ended has a successor to carry into. Board members never get leave.
 */
export async function rollLeaveCycles(input?: {
  asOf?: Date;
  organizationId?: string;
}): Promise<RollLeaveCyclesResult> {
  const asOf = input?.asOf ?? new Date();

  const contracts = await prisma.employmentContract.findMany({
    where: {
      ...liveEmploymentContractWhere,
      employee: {
        ...staffOnlyEmployeeWhere(),
        ...(input?.organizationId
          ? { organizationId: input.organizationId }
          : {}),
      },
    },
    select: { id: true, contractNumber: true },
  });

  let created = 0;
  const errors: string[] = [];

  for (const contract of contracts) {
    try {
      const result = await ensureRollingLeaveCyclesForContract(contract.id, {
        asOf,
      });
      created += result.created;
    } catch (error) {
      errors.push(
        `${contract.contractNumber ?? contract.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  return { contracts: contracts.length, created, errors };
}

/** Create any due leave-year cycles for one contract (no-op for single-cycle types). */
export async function ensureRollingLeaveCyclesForContract(
  contractId: string,
  options?: {
    asOf?: Date;
    createdByUserId?: string | null;
    overrides?: Map<string, number>;
    db?: DbClient;
  },
): Promise<{ created: number }> {
  const db = options?.db ?? prisma;
  const contract = await db.employmentContract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      employeeId: true,
      startDate: true,
      endDate: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      employee: {
        select: {
          organizationId: true,
          employmentType: true,
          hireDate: true,
          workforceCategory: true,
        },
      },
    },
  });

  if (!contract || !isHrManagedWorkforce(contract.employee.workforceCategory)) {
    return { created: 0 };
  }

  const rollingTypes = await resolveRollingLeaveTypes(db, contract);
  if (rollingTypes.leaveTypes.length === 0) {
    return { created: 0 };
  }

  const yearRows = await db.employmentContractLeaveYear.findMany({
    where: { contractId: contract.id },
    select: {
      yearIndex: true,
      vacationDays: true,
      additionalVacationDays: true,
      sickDays: true,
      personalDays: true,
    },
  });

  return createRollingLeaveCycles(db, {
    contract,
    yearRows: yearRows.map(contractYearRowDays),
    leaveTypes: rollingTypes.leaveTypes,
    existingRows: rollingTypes.existingRows,
    // Contract VAC / SICK overrides apply to every leave year.
    overrides:
      options?.overrides ??
      new Map(
        entitlementOverridesFromContractFields(contract).map((override) => [
          override.leaveTypeCode.toUpperCase(),
          override.entitlementDays,
        ]),
      ),
    asOf: options?.asOf ?? new Date(),
    createdByUserId: options?.createdByUserId,
  });
}

type DecimalLike = { toString(): string } | null;

function daysOrNull(value: DecimalLike): number | null {
  return value == null ? null : Number(value.toString());
}

export function contractYearRowDays(row: {
  yearIndex: number;
  vacationDays: DecimalLike;
  additionalVacationDays: DecimalLike;
  sickDays: DecimalLike;
  personalDays: DecimalLike;
}): ContractYearRowDays {
  return {
    yearIndex: row.yearIndex,
    vacationDays: daysOrNull(row.vacationDays),
    additionalVacationDays: daysOrNull(row.additionalVacationDays),
    sickDays: daysOrNull(row.sickDays),
    personalDays: daysOrNull(row.personalDays),
  };
}

/** Active balance leave types of the organisation that roll for this contract. */
export async function resolveRollingLeaveTypes(
  db: DbClient,
  contract: RollingCycleContract,
): Promise<{
  leaveTypes: RollingLeaveType[];
  modeByType: Map<string, LeaveCycleMode>;
  existingRows: ExistingCycleRow[];
}> {
  // Sequential: this may run on an interactive transaction client.
  const organizationBasis = await loadOrganizationLeaveYearBasis(
    db,
    contract.employee.organizationId,
  );
  const leaveTypes = await db.leaveType.findMany({
    where: {
      organizationId: contract.employee.organizationId,
      isActive: true,
      requiresBalance: true,
    },
    select: {
      id: true,
      code: true,
      name: true,
      category: true,
      leaveYearBasis: true,
    },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
  const existingRows = await db.employeeLeaveBalance.findMany({
    where: { contractId: contract.id, supersededAt: null },
    select: {
      leaveTypeId: true,
      cycleStart: true,
      cycleEnd: true,
      leaveYearBasis: true,
    },
  });

  const modeByType = new Map<string, LeaveCycleMode>();
  const rolling: RollingLeaveType[] = [];

  for (const leaveType of leaveTypes) {
    const mode = resolveContractLeaveCycleMode({
      contractEnd: contract.endDate,
      organizationBasis,
      leaveTypeBasis: leaveType.leaveYearBasis,
      existingRows: existingRows.filter(
        (row) => row.leaveTypeId === leaveType.id,
      ),
    });
    modeByType.set(leaveType.id, mode);
    if (mode.mode === "rolling") {
      rolling.push({
        id: leaveType.id,
        code: leaveType.code,
        name: leaveType.name,
        category: leaveType.category,
        basis: mode.basis,
      });
    }
  }

  return { leaveTypes: rolling, modeByType, existingRows };
}
