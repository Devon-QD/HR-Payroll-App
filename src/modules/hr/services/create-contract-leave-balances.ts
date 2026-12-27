import { LeaveBalanceTransactionType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  entitlementOverridesFromContractFields,
  type LeaveEntitlementOverride,
} from "@/src/modules/hr/lib/contract-leave-overrides";
import {
  entitlementQuantityDelta,
} from "@/src/modules/hr/lib/contract-leave-entitlement";
import { summedPersonalEntitlementFromYearRows } from "@/src/modules/hr/lib/contract-leave-years";
import { usesUpfrontEntitlementGrant } from "@/src/modules/hr/lib/leave-accrual";
import { isHrManagedWorkforce } from "@/src/modules/hr/lib/hr-managed-workforce";
import { calculateContractLeaveEntitlement } from "@/src/modules/hr/services/calculate-contract-leave-entitlement";
import { ensurePersonalLeaveType } from "@/src/modules/hr/services/ensure-personal-leave-type";
import { loadLeaveGrantRules } from "@/src/modules/hr/services/leave-grant-rules";
import {
  contractYearRowDays,
  createRollingLeaveCycles,
  loadOrganizationLeaveCounting,
  resolveRollingLeaveTypes,
} from "@/src/modules/hr/services/rolling-leave-cycles";

export type { LeaveEntitlementOverride };

export type CreateContractLeaveBalancesOptions = {
  entitlementOverrides?: LeaveEntitlementOverride[];
  /**
   * Leave-year cycles (open-ended contracts, calendar / anniversary leave
   * years) are created up to the one containing this date. Default: now.
   */
  asOf?: Date;
};

export type CreateContractLeaveBalancesResult = {
  contractId: string;
  employeeId: string;
  created: number;
  updated: number;
};

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Pass `db` as an open transaction client to make balance generation atomic
 * with the surrounding write (e.g. contract creation). Defaults to the shared
 * Prisma client for standalone use.
 */
export async function createContractLeaveBalances(
  contractId: string,
  createdByUserId?: string | null,
  options?: CreateContractLeaveBalancesOptions,
  db: DbClient = prisma,
): Promise<CreateContractLeaveBalancesResult> {
  const contract = await db.employmentContract.findUnique({
    where: {
      id: contractId,
    },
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

  if (!contract) {
    throw new Error("We couldn't find this contract. It may have been deleted — refresh the page.");
  }

  // Board members are payroll-only: no leave balances are created.
  if (!isHrManagedWorkforce(contract.employee.workforceCategory)) {
    return {
      contractId: contract.id,
      employeeId: contract.employeeId,
      created: 0,
      updated: 0,
    };
  }

  // Single cycle (fixed-term, contract-period leave year): the window is the
  // employment contract period only. Never use probationEndDate (or any
  // shorter HR milestone) as cycleEnd — probation does not shorten payable or
  // leave-entitlement coverage. Open-ended contracts and calendar /
  // anniversary leave years get one cycle per leave year instead
  // (rolling-leave-cycles.ts); a single cycle always has an end date.
  const contractEndDate = contract.endDate;
  const overrideByCode = new Map(
    entitlementOverridesFromContractFields(contract).map((override) => [
      override.leaveTypeCode.toUpperCase(),
      override.entitlementDays,
    ]),
  );

  // Explicit options win over stored contract columns (same codes).
  for (const override of options?.entitlementOverrides ?? []) {
    overrideByCode.set(
      override.leaveTypeCode.toUpperCase(),
      override.entitlementDays,
    );
  }

  // Contract leave-year personalDays create a PERSONAL balance even when the
  // caller only passed VAC/SICK overrides (or none).
  if (
    !overrideByCode.has("PERSONAL") &&
    !overrideByCode.has("PERS")
  ) {
    const leaveYears = await db.employmentContractLeaveYear.findMany({
      where: { contractId: contract.id },
      select: {
        personalDays: true,
      },
    });
    const personalSum = summedPersonalEntitlementFromYearRows(
      leaveYears.map((year) => ({
        personalDays:
          year.personalDays == null
            ? null
            : Number(year.personalDays.toString()),
      })),
    );
    if (personalSum != null) {
      overrideByCode.set("PERSONAL", personalSum);
    }
  }

  if (overrideByCode.has("PERSONAL") || overrideByCode.has("PERS")) {
    await ensurePersonalLeaveType(contract.employee.organizationId, db);
  }

  // Which leave types roll by leave year for this contract (see
  // resolveContractLeaveCycleMode). Rolling types skip the single-cycle path.
  const rolling = await resolveRollingLeaveTypes(db, contract);
  const isSingleCycle = (leaveTypeId: string) =>
    Boolean(contractEndDate) &&
    rolling.modeByType.get(leaveTypeId)?.mode !== "rolling";
  const allOverrides = new Map(overrideByCode);

  const counting = await loadOrganizationLeaveCounting(db, contract.employee.organizationId);
  const grantTypes = await db.leaveType.findMany({
    where: { organizationId: contract.employee.organizationId, isActive: true, requiresBalance: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true },
  });
  // A balance already there keeps where its days came from: only a new one
  // takes the person's employment profile.
  const kept = new Map<string, { profileAmountId: string | null }>();
  for (const row of await db.employeeLeaveBalance.findMany({
    where: { contractId: contract.id },
    orderBy: { cycleEnd: "asc" },
    select: { leaveTypeId: true, profileAmountId: true },
  })) {
    kept.set(row.leaveTypeId, { profileAmountId: row.profileAmountId });
  }
  const rules = await loadLeaveGrantRules(db, {
    contractId: contract.id,
    employeeId: contract.employeeId,
    organizationId: contract.employee.organizationId,
    employmentType: contract.employee.employmentType,
    hireDate: contract.employee.hireDate,
    leaveTypeIds: grantTypes.map((type) => type.id),
    counting,
    keptAmountIds: [...kept.values()].map((row) => row.profileAmountId),
  });
  const selectedRules = grantTypes.flatMap((leaveType) => {
    const rule = rules.ruleFor(leaveType.id, contract.startDate, kept.get(leaveType.id));
    return rule ? [{ ...rule, leaveTypeId: leaveType.id, leaveType }] : [];
  });

  type BalancePlan = {
    leaveTypeId: string;
    leaveTypeCode: string;
    leaveTypeName: string;
    entitlement: Prisma.Decimal;
    /** Null when the days were typed on the contract, or come from the leave type's rule. */
    profileAmountId: string | null;
  };

  const plans: BalancePlan[] = [];
  const plannedTypeIds = new Set<string>();

  for (const rule of selectedRules) {
    if (!contractEndDate || !isSingleCycle(rule.leaveTypeId)) {
      continue;
    }
    const overrideDays = overrideByCode.get(rule.leaveType.code.toUpperCase());
    // MONTHLY / PER_PAY_PERIOD: entitlement stays 0; scheduled accrual job posts.
    // Contract overrides still grant upfront (explicit HR override wins).
    const entitlement =
      overrideDays !== undefined
        ? new Prisma.Decimal(overrideDays)
        : usesUpfrontEntitlementGrant(rule.accrualMethod)
          ? calculateContractLeaveEntitlement({
              annualEntitlement: rule.annualEntitlement,
              contractStart: contract.startDate,
              contractEnd: contractEndDate,
              prorate: rule.prorateFirstYear,
              prorateFinalYear: rule.prorateFinalYear,
              partMonths: counting.partMonths,
            })
          : new Prisma.Decimal(0);

    plans.push({
      leaveTypeId: rule.leaveTypeId,
      leaveTypeCode: rule.leaveType.code,
      leaveTypeName: rule.leaveType.name,
      entitlement,
      profileAmountId: overrideDays === undefined ? rule.profileAmountId : null,
    });
    plannedTypeIds.add(rule.leaveTypeId);
    overrideByCode.delete(rule.leaveType.code.toUpperCase());
  }

  // Overrides for leave types that have no matching entitlement rule.
  // Codes are matched first; PERSONAL/PERS (and category aliases) also resolve
  // to an active PERSONAL-category leave type when present in the org.
  if (overrideByCode.size > 0) {
    const leftoverCodes = [...overrideByCode.keys()];
    const personalAliasCodes = leftoverCodes.filter((code) => {
      const upper = code.toUpperCase();
      return upper === "PERSONAL" || upper === "PERS";
    });
    const leaveTypes = await db.leaveType.findMany({
      where: {
        organizationId: contract.employee.organizationId,
        isActive: true,
        requiresBalance: true,
        OR: [
          {
            code: {
              in: leftoverCodes,
            },
          },
          ...(personalAliasCodes.length > 0
            ? [{ category: "PERSONAL" as const }]
            : []),
        ],
      },
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
      },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });

    const consumedCodes = new Set<string>();

    for (const leaveType of leaveTypes) {
      if (plannedTypeIds.has(leaveType.id) || !isSingleCycle(leaveType.id)) {
        continue;
      }

      let overrideDays = overrideByCode.get(leaveType.code.toUpperCase());

      if (overrideDays === undefined && leaveType.category === "PERSONAL") {
        for (const alias of personalAliasCodes) {
          const days = overrideByCode.get(alias);
          if (days !== undefined) {
            overrideDays = days;
            consumedCodes.add(alias);
            break;
          }
        }
      }

      if (overrideDays === undefined) {
        continue;
      }

      plans.push({
        leaveTypeId: leaveType.id,
        leaveTypeCode: leaveType.code,
        leaveTypeName: leaveType.name,
        entitlement: new Prisma.Decimal(overrideDays),
        profileAmountId: null,
      });
      plannedTypeIds.add(leaveType.id);
      consumedCodes.add(leaveType.code.toUpperCase());
    }

    for (const code of consumedCodes) {
      overrideByCode.delete(code);
    }
  }

  let created = 0;
  let updated = 0;

  for (const plan of plans) {
    if (!contractEndDate) {
      continue;
    }
    // One active balance row per contract+type; cycle window may be updated in place.
    const existing = await db.employeeLeaveBalance.findFirst({
      where: {
        contractId: contract.id,
        leaveTypeId: plan.leaveTypeId,
      },
      orderBy: [{ cycleEnd: "desc" }],
      select: {
        id: true,
        entitlement: true,
        availableBalance: true,
        taken: true,
        reserved: true,
        adjustments: true,
        carriedForward: true,
        accrued: true,
        openingBalance: true,
      },
    });

    if (existing) {
      const availableBalance = existing.openingBalance
        .plus(plan.entitlement)
        .plus(existing.accrued)
        .plus(existing.carriedForward)
        .plus(existing.adjustments)
        .minus(existing.reserved)
        .minus(existing.taken);
      const entitlementDelta = entitlementQuantityDelta(
        existing.entitlement.toString(),
        plan.entitlement.toString(),
      );

      const writeEntitlementUpdate = async (tx: Prisma.TransactionClient) => {
        await tx.employeeLeaveBalance.update({
          where: {
            id: existing.id,
          },
          data: {
            employeeId: contract.employeeId,
            cycleStart: contract.startDate,
            cycleEnd: contractEndDate,
            entitlement: plan.entitlement,
            profileAmountId: plan.profileAmountId,
            availableBalance,
            lastCalculatedAt: new Date(),
          },
        });

        if (entitlementDelta === null) {
          return;
        }

        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId: contract.employeeId,
            contractId: contract.id,
            leaveTypeId: plan.leaveTypeId,
            leaveBalanceId: existing.id,
            transactionType: LeaveBalanceTransactionType.ENTITLEMENT,
            quantity: new Prisma.Decimal(entitlementDelta),
            balanceBefore: existing.availableBalance,
            balanceAfter: availableBalance,
            effectiveDate: contract.startDate,
            referenceType: "EMPLOYMENT_CONTRACT",
            referenceId: contract.id,
            description:
              `${plan.leaveTypeName} entitlement updated by ` +
              `${entitlementDelta} for contract period ` +
              `${contract.startDate.toISOString().slice(0, 10)} ` +
              `to ${contractEndDate.toISOString().slice(0, 10)}.`,
            createdByUserId: createdByUserId ?? null,
          },
        });
      };

      if ("$transaction" in db) {
        await db.$transaction(writeEntitlementUpdate);
      } else {
        await writeEntitlementUpdate(db);
      }

      updated += 1;
      continue;
    }

    const writeBalanceWithLedger = async (tx: Prisma.TransactionClient) => {
      const balance = await tx.employeeLeaveBalance.create({
        data: {
          employeeId: contract.employeeId,
          contractId: contract.id,
          leaveTypeId: plan.leaveTypeId,
          cycleStart: contract.startDate,
          cycleEnd: contractEndDate,
          entitlement: plan.entitlement,
          profileAmountId: plan.profileAmountId,
          availableBalance: plan.entitlement,
          lastCalculatedAt: new Date(),
        },
      });

      await tx.leaveBalanceTransaction.create({
        data: {
          employeeId: contract.employeeId,
          contractId: contract.id,
          leaveTypeId: plan.leaveTypeId,
          leaveBalanceId: balance.id,
          transactionType: LeaveBalanceTransactionType.ENTITLEMENT,
          quantity: plan.entitlement,
          balanceBefore: new Prisma.Decimal(0),
          balanceAfter: plan.entitlement,
          effectiveDate: contract.startDate,
          referenceType: "EMPLOYMENT_CONTRACT",
          referenceId: contract.id,
          description:
            `${plan.leaveTypeName} entitlement generated ` +
            `for contract period ` +
            `${contract.startDate.toISOString().slice(0, 10)} ` +
            `to ${contractEndDate.toISOString().slice(0, 10)}.`,
          createdByUserId: createdByUserId ?? null,
        },
      });
    };

    // Balance + ledger entry stay atomic: reuse the caller's transaction when
    // one was passed in, otherwise open a local one.
    if ("$transaction" in db) {
      await db.$transaction(writeBalanceWithLedger);
    } else {
      await writeBalanceWithLedger(db);
    }

    created += 1;
  }

  const yearRows =
    rolling.leaveTypes.length > 0
      ? await db.employmentContractLeaveYear.findMany({
          where: { contractId: contract.id },
          select: {
            yearIndex: true,
            vacationDays: true,
            additionalVacationDays: true,
            sickDays: true,
            personalDays: true,
          },
        })
      : [];
  const rollingResult = await createRollingLeaveCycles(db, {
    contract,
    yearRows: yearRows.map(contractYearRowDays),
    leaveTypes: rolling.leaveTypes,
    existingRows: rolling.existingRows,
    overrides: allOverrides,
    asOf: options?.asOf ?? new Date(),
    createdByUserId,
  });
  created += rollingResult.created;

  return {
    contractId: contract.id,
    employeeId: contract.employeeId,
    created,
    updated,
  };
}
