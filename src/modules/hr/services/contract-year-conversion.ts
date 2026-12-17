import {
  LeaveBalanceTransactionType,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  serviceMonthsFor,
  selectGrantRules,
} from "@/src/modules/hr/lib/contract-leave-entitlement";
import {
  carryRuleMismatches,
  contractYearCycles,
  contractYearGrant,
  leaveKind,
  planContractYearLeave,
  roundDays,
  scaleUsageDays,
  type CarryRules,
  type ContractYearPlan,
  type ContractYearPlanYear,
  type LeaveKind,
  type LeaveUsageDay,
} from "@/src/modules/hr/lib/contract-year-leave";
import { isHrManagedWorkforce } from "@/src/modules/hr/lib/hr-managed-workforce";
import {
  LEAVE_CARRY_EXPIRY_REFERENCE_TYPE,
  LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
  usesUpfrontEntitlementGrant,
} from "@/src/modules/hr/lib/leave-accrual";
import { utcDay } from "@/src/modules/hr/lib/leave-year";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { LEAVE_CONTRACT_YEAR_CONVERSION_REFERENCE_TYPE } from "@/src/modules/hr/services/apply-vacation-slice-movement";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import {
  contractYearRowDays,
  loadOrganizationLeaveCounting,
  loadOrganizationLeaveYearBasis,
} from "@/src/modules/hr/services/rolling-leave-cycles";

/**
 * Convert running fixed-term contracts from one whole-contract leave balance
 * per leave type to one balance per contract year.
 *
 * - `planContractYearConversions` is read-only (the dry-run).
 * - `applyContractYearConversion` writes one contract in one transaction,
 *   only with an approval reference. It never deletes or edits history:
 *   the whole-contract row is marked superseded (numbers untouched), new
 *   contract-year rows get their own ledger, open requests are re-pointed to
 *   the contract year they fall in, and an audit event records it all.
 *   Running it again does nothing (a superseded row is never converted twice).
 */

const TAKEN_STATUSES = ["APPROVED", "RECEIVED"] as const;
const RESERVED_STATUSES = [
  "SUBMITTED",
  "AWAITING_ACKNOWLEDGEMENT",
  "PENDING_APPROVAL",
  "MANAGER_APPROVED",
] as const;

function n(value: { toString(): string } | null | undefined): number {
  if (value == null) return 0;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export type ConversionRequestLink = {
  requestId: string;
  requestNumber: string | null;
  startDate: Date;
  status: string;
  /** Days of this request in each contract year (index → days). */
  daysByYear: Map<number, number>;
  bucket: "taken" | "reserved";
  /** Vacation slice of a personal request (not the request's own balance). */
  slice: boolean;
};

export type LeaveTypeConversion = {
  leaveTypeId: string;
  code: string;
  name: string;
  kind: LeaveKind;
  rules: CarryRules;
  /** Leave-type settings that differ from the owner's contract-year rules. */
  ruleMismatches: string[];
  oldRow: {
    id: string;
    cycleStart: Date;
    cycleEnd: Date;
    entitlement: number;
    openingBalance: number;
    carriedForward: number;
    adjustments: number;
    accrued: number;
    taken: number;
    reserved: number;
    expired: number;
    availableBalance: number;
  };
  /** One contract year covering the whole contract: the row is only relabelled. */
  relabelOnly: boolean;
  plan: ContractYearPlan;
  requests: ConversionRequestLink[];
};

export type ContractConversionPlan = {
  contractId: string;
  contractNumber: string | null;
  employeeName: string;
  employeeId: string;
  organizationId: string;
  contractStart: Date;
  contractEnd: Date;
  asOf: Date;
  leaveTypes: LeaveTypeConversion[];
  /** Reasons this contract cannot be converted (left as it is). */
  blockers: string[];
};

export type ConversionPlanSet = {
  asOf: Date;
  organizationLeaveYear: Record<string, string>;
  contracts: ContractConversionPlan[];
};

/** Read-only: what converting every running fixed-term contract would do. */
export async function planContractYearConversions(input: {
  asOf?: Date;
  organizationId?: string;
  contractNumbers?: string[];
}): Promise<ConversionPlanSet> {
  const asOf = utcDay(input.asOf ?? new Date());

  const contracts = await prisma.employmentContract.findMany({
    where: {
      ...liveEmploymentContractWhere,
      endDate: { not: null },
      ...(input.contractNumbers?.length
        ? { contractNumber: { in: input.contractNumbers } }
        : {}),
      employee: {
        ...staffOnlyEmployeeWhere(),
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
      },
      leaveBalances: {
        some: { leaveYearBasis: null, supersededAt: null },
      },
    },
    orderBy: [{ contractNumber: "asc" }, { startDate: "asc" }],
    select: { id: true },
  });

  const plans: ContractConversionPlan[] = [];
  const organizationLeaveYear: Record<string, string> = {};
  for (const contract of contracts) {
    const plan = await planContractYearConversion(contract.id, asOf);
    if (!plan) continue;
    if (!(plan.organizationId in organizationLeaveYear)) {
      organizationLeaveYear[plan.organizationId] =
        await loadOrganizationLeaveYearBasis(prisma, plan.organizationId);
    }
    plans.push(plan);
  }

  return { asOf, organizationLeaveYear, contracts: plans };
}

/** Read-only plan for one contract (null when there is nothing to convert). */
export async function planContractYearConversion(
  contractId: string,
  asOfInput: Date,
): Promise<ContractConversionPlan | null> {
  const asOf = utcDay(asOfInput);
  const contract = await prisma.employmentContract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      contractNumber: true,
      employeeId: true,
      startDate: true,
      endDate: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      employee: {
        select: {
          organizationId: true,
          firstName: true,
          lastName: true,
          employmentType: true,
          hireDate: true,
          workforceCategory: true,
        },
      },
      leaveYears: {
        select: {
          yearIndex: true,
          vacationDays: true,
          additionalVacationDays: true,
          sickDays: true,
          personalDays: true,
        },
      },
    },
  });

  if (
    !contract ||
    !contract.endDate ||
    !isHrManagedWorkforce(contract.employee.workforceCategory)
  ) {
    return null;
  }

  const rows = await prisma.employeeLeaveBalance.findMany({
    where: { contractId, leaveYearBasis: null, supersededAt: null },
    orderBy: { cycleStart: "asc" },
    select: {
      id: true,
      leaveTypeId: true,
      cycleStart: true,
      cycleEnd: true,
      entitlement: true,
      openingBalance: true,
      carriedForward: true,
      adjustments: true,
      accrued: true,
      taken: true,
      reserved: true,
      expired: true,
      availableBalance: true,
      leaveType: {
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          sortOrder: true,
          carryForwardAllowed: true,
          carryForwardLimit: true,
          carryForwardExpiryDays: true,
        },
      },
    },
  });
  if (rows.length === 0) return null;

  const blockers: string[] = [];
  const cycles = contractYearCycles({
    contractStart: contract.startDate,
    contractEnd: contract.endDate,
  });
  const yearRows = contract.leaveYears.map(contractYearRowDays);

  const rules = await prisma.leaveEntitlementRule.findMany({
    where: {
      organizationId: contract.employee.organizationId,
      isActive: true,
      leaveTypeId: { in: rows.map((row) => row.leaveTypeId) },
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

  const requests = await prisma.leaveRequest.findMany({
    where: {
      contractId,
      status: { in: [...TAKEN_STATUSES, ...RESERVED_STATUSES] },
    },
    select: {
      id: true,
      requestNumber: true,
      status: true,
      startDate: true,
      leaveBalanceId: true,
      leaveTypeId: true,
      vacationSliceQuantity: true,
      days: { select: { leaveDate: true, quantity: true }, orderBy: { leaveDate: "asc" } },
    },
  });

  const leaveTypes: LeaveTypeConversion[] = [];
  const seenTypes = new Set<string>();
  const counting = await loadOrganizationLeaveCounting(prisma, contract.employee.organizationId);

  for (const row of rows) {
    const lt = row.leaveType;
    if (seenTypes.has(lt.id)) {
      blockers.push(`${lt.name}: more than one whole-contract balance row.`);
      continue;
    }
    seenTypes.add(lt.id);

    const sameWindow =
      utcDay(row.cycleStart).getTime() === utcDay(contract.startDate).getTime() &&
      utcDay(row.cycleEnd).getTime() === utcDay(contract.endDate).getTime();
    if (!sameWindow) {
      blockers.push(
        `${lt.name}: balance ${iso(row.cycleStart)} to ${iso(row.cycleEnd)} does not match the contract ${iso(contract.startDate)} to ${iso(contract.endDate)}.`,
      );
    }

    const kind = leaveKind(lt);
    const carryRules: CarryRules = {
      carryForwardAllowed: lt.carryForwardAllowed,
      carryForwardLimit:
        lt.carryForwardLimit == null ? null : n(lt.carryForwardLimit),
      carryForwardExpiryDays: lt.carryForwardExpiryDays,
    };
    const contractDays =
      kind === "VACATION"
        ? contract.vacationLeaveDaysOverride
        : kind === "SICK"
          ? contract.sickLeaveDaysOverride
          : null;

    const grants = cycles.map((cycle) => {
      const effective = rules.filter(
        (rule) =>
          rule.leaveTypeId === lt.id &&
          utcDay(rule.effectiveFrom).getTime() <= cycle.start.getTime() &&
          (rule.effectiveTo == null ||
            utcDay(rule.effectiveTo).getTime() >= cycle.start.getTime()),
      );
      const serviceMonths = contract.employee.hireDate
        ? serviceMonthsFor(contract.employee.hireDate, cycle.start, counting.serviceMonths)
        : null;
      const rule = selectGrantRules(effective, serviceMonths)[0];
      return contractYearGrant({
        kind,
        cycle,
        yearRow: yearRows.find((year) => year.yearIndex === cycle.index),
        contractDays: contractDays == null ? null : n(contractDays),
        rule: rule
          ? {
              annualEntitlement: n(rule.annualEntitlement),
              prorateFirstYear: rule.prorateFirstYear,
              prorateFinalYear: rule.prorateFinalYear,
              upfront: usesUpfrontEntitlementGrant(rule.accrualMethod),
            }
          : null,
        partMonths: counting.partMonths,
      });
    });

    // Leave on this balance: the type's own requests, plus vacation slices
    // of personal requests posted to this (vacation) row.
    const sliceRequestIds =
      kind === "VACATION"
        ? new Set(
            (
              await prisma.leaveBalanceTransaction.findMany({
                where: { leaveBalanceId: row.id, referenceType: "LeaveRequest" },
                select: { referenceId: true },
              })
            )
              .map((tx) => tx.referenceId)
              .filter((id): id is string => Boolean(id)),
          )
        : new Set<string>();

    const usage: LeaveUsageDay[] = [];
    const links: ConversionRequestLink[] = [];
    for (const request of requests) {
      const own = request.leaveBalanceId === row.id;
      const slice =
        !own &&
        request.leaveTypeId !== lt.id &&
        sliceRequestIds.has(request.id) &&
        n(request.vacationSliceQuantity) > 0;
      if (!own && !slice) continue;

      const bucket = (TAKEN_STATUSES as readonly string[]).includes(request.status)
        ? ("taken" as const)
        : ("reserved" as const);
      const rawDays = request.days.map((day) => ({
        date: day.leaveDate,
        quantity: n(day.quantity),
      }));
      const days = slice
        ? scaleUsageDays(rawDays, n(request.vacationSliceQuantity))
        : rawDays;
      const daysByYear = new Map<number, number>();
      for (const day of days) {
        usage.push({ ...day, bucket, requestId: request.id });
        const cycle =
          cycles.find(
            (c) =>
              utcDay(day.date).getTime() >= c.start.getTime() &&
              utcDay(day.date).getTime() <= c.end.getTime(),
          ) ?? cycles[cycles.length - 1];
        daysByYear.set(
          cycle.index,
          roundDays((daysByYear.get(cycle.index) ?? 0) + day.quantity),
        );
      }
      links.push({
        requestId: request.id,
        requestNumber: request.requestNumber,
        startDate: request.startDate,
        status: request.status,
        daysByYear,
        bucket,
        slice,
      });
    }

    const lastDated = async (type: LeaveBalanceTransactionType) =>
      (
        await prisma.leaveBalanceTransaction.findFirst({
          where: { leaveBalanceId: row.id, transactionType: type },
          orderBy: { effectiveDate: "desc" },
          select: { effectiveDate: true },
        })
      )?.effectiveDate ?? asOf;

    const dated = [];
    if (n(row.adjustments) !== 0) {
      dated.push({ date: await lastDated("ADJUSTMENT"), quantity: n(row.adjustments) });
    }
    if (n(row.accrued) !== 0) {
      dated.push({ date: await lastDated("ACCRUAL"), quantity: n(row.accrued) });
    }
    if (n(row.expired) !== 0) {
      dated.push({ date: await lastDated("EXPIRY"), quantity: -n(row.expired) });
    }

    const plan = planContractYearLeave({
      kind,
      cycles,
      grants,
      rules: carryRules,
      usage,
      openingAndCarried: n(row.openingBalance) + n(row.carriedForward),
      dated,
      ledgerTaken: n(row.taken),
      ledgerReserved: n(row.reserved),
      asOf,
    });

    leaveTypes.push({
      leaveTypeId: lt.id,
      code: lt.code,
      name: lt.name,
      kind,
      rules: carryRules,
      ruleMismatches: carryRuleMismatches(kind, carryRules),
      oldRow: {
        id: row.id,
        cycleStart: row.cycleStart,
        cycleEnd: row.cycleEnd,
        entitlement: n(row.entitlement),
        openingBalance: n(row.openingBalance),
        carriedForward: n(row.carriedForward),
        adjustments: n(row.adjustments),
        accrued: n(row.accrued),
        taken: n(row.taken),
        reserved: n(row.reserved),
        expired: n(row.expired),
        availableBalance: n(row.availableBalance),
      },
      relabelOnly: cycles.length === 1,
      plan,
      requests: links,
    });
  }

  leaveTypes.sort((a, b) => a.code.localeCompare(b.code));

  return {
    contractId: contract.id,
    contractNumber: contract.contractNumber,
    employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`.trim(),
    employeeId: contract.employeeId,
    organizationId: contract.employee.organizationId,
    contractStart: contract.startDate,
    contractEnd: contract.endDate,
    asOf,
    leaveTypes,
    blockers,
  };
}

/** The contract years that get a balance row now: started, or holding booked leave. */
export function yearsToCreate(conversion: LeaveTypeConversion): ContractYearPlanYear[] {
  return conversion.plan.years.filter(
    (year) =>
      year.open ||
      year.taken !== 0 ||
      year.reserved !== 0 ||
      year.carriedIn !== 0,
  );
}

function decimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(roundDays(value).toFixed(2));
}

export type ApplyConversionResult = {
  contractId: string;
  converted: boolean;
  reason?: string;
  rowsCreated: number;
  rowsSuperseded: number;
  rowsRelabelled: number;
  requestsRepointed: number;
};

/**
 * Write the conversion of one contract. Refuses without an approval
 * reference, when the plan has blockers, or when a leave type's year-end
 * settings differ from the owner's contract-year rules (so what happens at
 * year end is exactly what was approved). Idempotent.
 */
export async function applyContractYearConversion(input: {
  contractId: string;
  asOf: Date;
  approvedBy: string;
  actorUserId?: string | null;
}): Promise<ApplyConversionResult> {
  const approvedBy = input.approvedBy.trim();
  const empty = {
    contractId: input.contractId,
    rowsCreated: 0,
    rowsSuperseded: 0,
    rowsRelabelled: 0,
    requestsRepointed: 0,
  };
  if (approvedBy.length < 3) {
    throw new Error("An approval reference is required to convert leave balances.");
  }

  const plan = await planContractYearConversion(input.contractId, input.asOf);
  if (!plan || plan.leaveTypes.length === 0) {
    return { ...empty, converted: false, reason: "nothing to convert" };
  }
  if (plan.blockers.length > 0) {
    return { ...empty, converted: false, reason: plan.blockers.join(" ") };
  }
  const mismatched = plan.leaveTypes.filter((lt) => lt.ruleMismatches.length > 0);
  if (mismatched.length > 0) {
    return {
      ...empty,
      converted: false,
      reason: mismatched
        .map((lt) => `${lt.name}: ${lt.ruleMismatches.join("; ")}`)
        .join(" | "),
    };
  }

  const now = new Date();
  const reason = `Replaced by contract-year balances (approved: ${approvedBy}).`;

  return prisma.$transaction(
    async (tx) => {
      let rowsCreated = 0;
      let rowsSuperseded = 0;
      let rowsRelabelled = 0;
      let requestsRepointed = 0;
      const auditTypes: Record<string, unknown>[] = [];

      for (const conversion of plan.leaveTypes) {
        // Idempotency: the row must still be an unconverted whole-contract row.
        const current = await tx.employeeLeaveBalance.findFirst({
          where: { id: conversion.oldRow.id, leaveYearBasis: null, supersededAt: null },
          select: { id: true, availableBalance: true, taken: true, reserved: true },
        });
        if (!current) continue;
        if (
          n(current.taken) !== conversion.oldRow.taken ||
          n(current.reserved) !== conversion.oldRow.reserved ||
          n(current.availableBalance) !== conversion.oldRow.availableBalance
        ) {
          throw new Error(
            `${plan.contractNumber ?? plan.contractId} ${conversion.name}: balance changed while converting; run again.`,
          );
        }

        if (conversion.relabelOnly) {
          // One contract year = the whole contract: same window, same numbers.
          await tx.employeeLeaveBalance.update({
            where: { id: conversion.oldRow.id },
            data: { leaveYearBasis: "CONTRACT_YEAR" },
          });
          rowsRelabelled += 1;
          auditTypes.push({
            leaveType: conversion.code,
            relabelled: conversion.oldRow.id,
          });
          continue;
        }

        const base = {
          employeeId: plan.employeeId,
          contractId: plan.contractId,
          leaveTypeId: conversion.leaveTypeId,
        };
        const created: { index: number; id: string }[] = [];

        for (const year of yearsToCreate(conversion)) {
          const isFirst = year.index === 1;
          const opening = isFirst ? conversion.oldRow.openingBalance : 0;
          const carriedFromEarlier = isFirst ? conversion.oldRow.carriedForward : 0;
          const datedOther = roundDays(year.other - opening - carriedFromEarlier);
          const closed = year.ended && !year.heldForReserved;
          const expired = roundDays(year.carriedInExpired + (closed ? year.lost : 0));
          const available = closed ? 0 : year.left;

          const row = await tx.employeeLeaveBalance.create({
            data: {
              ...base,
              cycleStart: year.start,
              cycleEnd: year.end,
              entitlement: decimal(year.grant),
              openingBalance: decimal(opening),
              carriedForward: decimal(
                carriedFromEarlier + year.carriedIn - year.carriedInExpired,
              ),
              adjustments: decimal(datedOther),
              taken: decimal(year.taken),
              reserved: decimal(year.reserved),
              expired: decimal(expired),
              availableBalance: decimal(available),
              leaveYearBasis: "CONTRACT_YEAR",
              lastCalculatedAt: now,
            },
          });
          created.push({ index: year.index, id: row.id });
          rowsCreated += 1;

          // Ledger for the new row, in order.
          let running = 0;
          const post = async (
            type: LeaveBalanceTransactionType,
            quantity: number,
            effect: number,
            description: string,
            reference: { type: string; id: string } = {
              type: LEAVE_CONTRACT_YEAR_CONVERSION_REFERENCE_TYPE,
              id: conversion.oldRow.id,
            },
            effectiveDate: Date = year.start,
          ) => {
            if (roundDays(quantity) === 0 && type !== "EXPIRY") return;
            const before = running;
            running = roundDays(running + effect);
            await tx.leaveBalanceTransaction.create({
              data: {
                ...base,
                leaveBalanceId: row.id,
                transactionType: type,
                quantity: decimal(quantity),
                balanceBefore: decimal(before),
                balanceAfter: decimal(running),
                effectiveDate,
                referenceType: reference.type,
                referenceId: reference.id,
                description,
                createdByUserId: input.actorUserId ?? null,
              },
            });
          };

          const span = `contract year ${year.index}, ${iso(year.start)} to ${iso(year.end)}`;
          await post("ENTITLEMENT", year.grant, year.grant, `${conversion.name} entitlement for ${span}${year.partial ? " (part year)" : ""}.`);
          await post("OPENING_BALANCE", opening, opening, `${conversion.name} opening balance moved from the whole-contract balance.`);
          await post("CARRY_FORWARD", carriedFromEarlier, carriedFromEarlier, `${conversion.name} carried from an earlier contract, moved from the whole-contract balance.`);
          await post("CARRY_FORWARD", year.carriedIn, year.carriedIn, `${conversion.name} carried forward from contract year ${year.index - 1}.`);
          await post("ADJUSTMENT", datedOther, datedOther, `${conversion.name} adjustments, accruals and expiries moved from the whole-contract balance.`);

          for (const link of conversion.requests) {
            const qty = link.daysByYear.get(year.index) ?? 0;
            if (qty === 0) continue;
            await post(
              link.bucket === "taken" ? "LEAVE_TAKEN" : "REQUEST_RESERVED",
              qty,
              -qty,
              `${conversion.name} ${link.bucket === "taken" ? "taken" : "reserved"}${link.slice ? " (personal leave from vacation)" : ""} for request ${link.requestNumber ?? link.requestId}, moved from the whole-contract balance.`,
              { type: LEAVE_CONTRACT_YEAR_CONVERSION_REFERENCE_TYPE, id: link.requestId },
              link.startDate,
            );
          }
          const undated =
            year.taken -
            conversion.requests.reduce(
              (sum, link) => sum + (link.bucket === "taken" ? (link.daysByYear.get(year.index) ?? 0) : 0),
              0,
            );
          await post("LEAVE_TAKEN", undated, -undated, `${conversion.name} taken without a dated request, moved from the whole-contract balance.`);
          const undatedReserved =
            year.reserved -
            conversion.requests.reduce(
              (sum, link) => sum + (link.bucket === "reserved" ? (link.daysByYear.get(year.index) ?? 0) : 0),
              0,
            );
          await post("REQUEST_RESERVED", undatedReserved, -undatedReserved, `${conversion.name} reserved without a dated request, moved from the whole-contract balance.`);

          if (year.carriedInExpired > 0) {
            await post(
              "EXPIRY",
              year.carriedInExpired,
              -year.carriedInExpired,
              `${conversion.name} carried-forward leave expired after policy window.`,
              { type: LEAVE_CARRY_EXPIRY_REFERENCE_TYPE, id: row.id },
            );
          }

          if (closed) {
            const dayAfter = new Date(year.end.getTime() + 24 * 60 * 60 * 1000);
            const close = { type: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE, id: row.id };
            if (year.carriedOut > 0) {
              await post("CARRY_FORWARD", -year.carriedOut, -year.carriedOut, `${conversion.name} balance carried forward at cycle end.`, close, dayAfter);
            }
            // Always one close marker so the year-end job leaves this year alone.
            await post(
              "EXPIRY",
              year.lost,
              -year.lost,
              year.isLast
                ? `${conversion.name} unused leave lost at the end of the contract.`
                : year.lost > 0
                  ? `${conversion.name} unused balance expired at cycle end.`
                  : `${conversion.name} cycle closed with no remaining balance.`,
              close,
              dayAfter,
            );
          }
        }

        // Requests now draw from the contract year they start in.
        for (const link of conversion.requests) {
          if (link.slice) continue;
          const yearIndex =
            conversion.plan.years.find(
              (year) =>
                utcDay(link.startDate).getTime() >= year.start.getTime() &&
                utcDay(link.startDate).getTime() <= year.end.getTime(),
            )?.index ?? created[created.length - 1]?.index;
          const target = created.find((row) => row.index === yearIndex);
          if (!target) continue;
          await tx.leaveRequest.update({
            where: { id: link.requestId },
            data: { leaveBalanceId: target.id },
          });
          requestsRepointed += 1;
        }

        await tx.employeeLeaveBalance.update({
          where: { id: conversion.oldRow.id },
          data: { supersededAt: now, supersededReason: reason },
        });
        rowsSuperseded += 1;

        auditTypes.push({
          leaveType: conversion.code,
          superseded: conversion.oldRow,
          created: created.map((row) => {
            const year = conversion.plan.years.find((y) => y.index === row.index)!;
            return {
              id: row.id,
              contractYear: row.index,
              start: iso(year.start),
              end: iso(year.end),
              allowance: year.grant,
              carriedIn: year.carriedIn,
              taken: year.taken,
              reserved: year.reserved,
              carriedOut: year.carriedOut,
              lost: year.lost,
              available: year.ended && !year.heldForReserved ? 0 : year.left,
            };
          }),
        });
      }

      if (auditTypes.length > 0) {
        await tx.auditEvent.create({
          data: {
            userId: input.actorUserId ?? null,
            organizationId: plan.organizationId,
            moduleKey: "hr",
            action: "LEAVE_CONTRACT_YEAR_CONVERSION",
            entityType: "EmploymentContract",
            entityId: plan.contractId,
            description: `Leave balances of contract ${plan.contractNumber ?? plan.contractId} split into contract years. ${reason}`,
            oldValues: Prisma.JsonNull,
            newValues: {
              approvedBy,
              asOf: iso(plan.asOf),
              leaveTypes: auditTypes,
            } as Prisma.InputJsonValue,
          },
        });
      }

      return {
        contractId: plan.contractId,
        converted: auditTypes.length > 0,
        rowsCreated,
        rowsSuperseded,
        rowsRelabelled,
        requestsRepointed,
      };
    },
    { timeout: 60_000 },
  );
}
