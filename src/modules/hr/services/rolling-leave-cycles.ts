import {
  LeaveBalanceTransactionType,
  Prisma,
  type EmploymentType,
  type LeaveYearBasis as PrismaLeaveYearBasis,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { dbOrDefault } from "@/src/lib/db-or-default";
import {
  serviceMonthsFor,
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
  type LeaveCounting,
  type LeaveCycleWindow,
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
/** The leave counting choices kept with the leave year (part months, service months). */
export async function loadOrganizationLeaveCounting(
  db: DbClient,
  organizationId: string,
): Promise<LeaveCounting> {
  const row = await db.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: LEAVE_YEAR_SETTING_CODE,
      },
    },
    select: { value: true, status: true },
  });
  const settings = parseLeaveYearSettings(row && row.status === "ACTIVE" ? row.value : null);
  return { partMonths: settings.partMonths, serviceMonths: settings.serviceMonths };
}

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

export type PlannedLeaveCycleGrant = {
  leaveType: RollingLeaveType;
  cycle: LeaveCycleWindow;
  /** Contract year number (1-based) when the basis is CONTRACT_YEAR; else null. */
  contractYear: number | null;
  entitlementDays: number;
};

export type LeaveYearOpenedEarlyAudit = {
  /** The leave date that needed the year (what was being booked or looked up). */
  requestedFor: Date;
  actorUserId?: string | null;
};

/** Audit action for a later leave year opened before it starts. */
export const LEAVE_YEAR_OPENED_EARLY_ACTION = "LEAVE_YEAR_OPENED_EARLY";

/**
 * The leave-year cycles that are missing for the given leave types (the first
 * one, then each year that has started by `asOf`), with the allowance each
 * would be granted. Read-only. An existing row — or any row overlapping the
 * window, such as a hand-entered one — means that year is not missing.
 */
export async function planRollingLeaveCycleGrants(
  db: DbClient,
  input: {
    contract: RollingCycleContract;
    leaveTypes: RollingLeaveType[];
    existingRows: ExistingCycleRow[];
    /** Contract overrides by upper-case code (per leave year, not pro-rated). */
    overrides: Map<string, number>;
    asOf: Date;
    /** Contract leave-year rows (allowance per contract year). */
    yearRows?: ContractYearRowDays[];
  },
): Promise<PlannedLeaveCycleGrant[]> {
  if (input.leaveTypes.length === 0) {
    return [];
  }

  const { contract } = input;
  const counting = await loadOrganizationLeaveCounting(db, contract.employee.organizationId);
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

  const grants: PlannedLeaveCycleGrant[] = [];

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
        ? serviceMonthsFor(contract.employee.hireDate, cycle.start, counting.serviceMonths)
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
            partMonths: counting.partMonths,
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
                partMonths: counting.partMonths,
              })
            : 0;

      grants.push({
        leaveType,
        cycle,
        contractYear: isContractYear ? yearIndex : null,
        entitlementDays,
      });
    }
  }

  return grants;
}

/**
 * Create the leave-year cycles that are due (the first one, then each year
 * that has started by `asOf`) for the given leave types. Only ever creates
 * missing cycles: an existing row — or any row overlapping the new window,
 * such as a hand-entered one — is never changed. With `openedEarly`, each
 * row that starts after today is recorded in the audit log.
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
    openedEarly?: LeaveYearOpenedEarlyAudit;
  },
): Promise<{ created: number }> {
  const { contract } = input;
  const grants = await planRollingLeaveCycleGrants(db, input);
  const today = utcDay(new Date()).getTime();

  let created = 0;

  for (const grant of grants) {
    const { leaveType, cycle } = grant;
    const isContractYear = grant.contractYear != null;
    const entitlement = new Prisma.Decimal(grant.entitlementDays);
    const auditEarly =
      input.openedEarly != null && cycle.start.getTime() > today;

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

      const yearLabel =
        (isContractYear
          ? `contract year ${grant.contractYear}, `
          : "leave year ") +
        `${isoDay(cycle.start)} to ${isoDay(cycle.end)}`;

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
            `${leaveType.name} entitlement for ${yearLabel}` +
            (cycle.partialStart || cycle.partialEnd ? " (part year)." : "."),
          createdByUserId: input.createdByUserId ?? null,
        },
      });

      if (auditEarly && input.openedEarly) {
        await tx.auditEvent.create({
          data: {
            userId: input.openedEarly.actorUserId ?? null,
            organizationId: contract.employee.organizationId,
            moduleKey: "hr",
            action: LEAVE_YEAR_OPENED_EARLY_ACTION,
            entityType: "EmploymentContract",
            entityId: contract.id,
            description:
              `${leaveType.name} balance for ${yearLabel} opened before it starts, ` +
              `for leave dated ${isoDay(input.openedEarly.requestedFor)}. ` +
              "No existing balance was changed.",
            oldValues: Prisma.JsonNull,
            newValues: {
              balanceId: balance.id,
              leaveTypeCode: leaveType.code,
              leaveYearBasis: leaveType.basis,
              contractYear: grant.contractYear,
              cycleStart: isoDay(cycle.start),
              cycleEnd: isoDay(cycle.end),
              entitlement: grant.entitlementDays,
              requestedFor: isoDay(input.openedEarly.requestedFor),
            } as Prisma.InputJsonValue,
          },
        });
      }
      return true;
    };

    const wrote =
      "$transaction" in db ? await db.$transaction(write) : await write(db);

    if (wrote) {
      created += 1;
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

const rollingContractSelect = {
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
} as const;

/**
 * Everything needed to plan one contract's leave-year cycles, or null when
 * the contract has none to roll (single contract-period cycle, Board, …).
 */
async function loadRollingCycleInput(
  db: DbClient,
  contractId: string,
  overrides?: Map<string, number>,
) {
  const contract = await db.employmentContract.findUnique({
    where: { id: contractId },
    select: rollingContractSelect,
  });

  if (!contract || !isHrManagedWorkforce(contract.employee.workforceCategory)) {
    return null;
  }

  const rollingTypes = await resolveRollingLeaveTypes(db, contract);
  if (rollingTypes.leaveTypes.length === 0) {
    return null;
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

  return {
    contract,
    yearRows: yearRows.map(contractYearRowDays),
    leaveTypes: rollingTypes.leaveTypes,
    existingRows: rollingTypes.existingRows,
    // Contract VAC / SICK overrides apply to every leave year.
    overrides:
      overrides ??
      new Map(
        entitlementOverridesFromContractFields(contract).map((override) => [
          override.leaveTypeCode.toUpperCase(),
          override.entitlementDays,
        ]),
      ),
  };
}

/** Create any due leave-year cycles for one contract (no-op for single-cycle types). */
export async function ensureRollingLeaveCyclesForContract(
  contractId: string,
  options?: {
    asOf?: Date;
    createdByUserId?: string | null;
    overrides?: Map<string, number>;
    db?: DbClient;
    /** Record rows that start after today in the audit log. */
    openedEarly?: LeaveYearOpenedEarlyAudit;
  },
): Promise<{ created: number }> {
  const db = dbOrDefault(options?.db);
  const loaded = await loadRollingCycleInput(db, contractId, options?.overrides);
  if (!loaded) {
    return { created: 0 };
  }

  return createRollingLeaveCycles(db, {
    ...loaded,
    asOf: options?.asOf ?? new Date(),
    createdByUserId: options?.createdByUserId,
    openedEarly: options?.openedEarly,
  });
}

/**
 * Leave dated in a later leave year (or contract year) of this contract: open
 * that year's balances now instead of when the year starts, so it can be
 * booked. Only missing rows are added (with the year's own allowance); no
 * existing balance is changed, and nothing past the contract end is opened.
 * Leave carried over from the year before is added later, when that year
 * closes (the year-end job). Each row opened ahead is audited.
 */
export async function openLeaveYearForDate(
  contractId: string,
  leaveDate: Date,
  options?: { actorUserId?: string | null; db?: DbClient },
): Promise<{ created: number }> {
  const db = dbOrDefault(options?.db);
  const day = utcDay(leaveDate);
  const contract = await db.employmentContract.findUnique({
    where: { id: contractId },
    select: { startDate: true, endDate: true },
  });
  if (
    !contract ||
    day.getTime() < utcDay(contract.startDate).getTime() ||
    (contract.endDate != null &&
      day.getTime() > utcDay(contract.endDate).getTime())
  ) {
    return { created: 0 };
  }

  const today = utcDay(new Date());
  return ensureRollingLeaveCyclesForContract(contractId, {
    db,
    asOf: day.getTime() > today.getTime() ? day : today,
    createdByUserId: options?.actorUserId ?? null,
    openedEarly: { requestedFor: day, actorUserId: options?.actorUserId },
  });
}

/**
 * Leave years not opened yet, through `through` (clipped to the contract
 * end), with the allowance each will get. Read-only: for showing a later
 * year on the request form before anything is booked in it.
 */
export async function projectUnopenedLeaveYears(
  contractId: string,
  through: Date,
  db: DbClient = prisma,
): Promise<PlannedLeaveCycleGrant[]> {
  const loaded = await loadRollingCycleInput(db, contractId);
  if (!loaded) {
    return [];
  }
  return planRollingLeaveCycleGrants(db, { ...loaded, asOf: through });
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
