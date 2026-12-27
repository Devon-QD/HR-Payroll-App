import { LeaveBalanceTransactionType, Prisma, type LeaveYearBasis as PrismaLeaveYearBasis } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { profileAmountSelect, toProfileAmount } from "@/src/modules/hr/data/get-leave-terms";
import { calculateContractLeaveEntitlementDays } from "@/src/modules/hr/lib/contract-leave-entitlement";
import { leaveKind } from "@/src/modules/hr/lib/contract-year-leave";
import { versionOn } from "@/src/modules/hr/lib/employment-profile";
import { contractYearIndex, cycleEntitlementDays, planLeaveCycles } from "@/src/modules/hr/lib/leave-year";
import { matchProfileAmount, type ProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { loadAmountFacts } from "@/src/modules/hr/services/leave-grant-rules";
import { loadServiceStart } from "@/src/modules/hr/services/leave-service";
import { loadOrganizationLeaveCounting, resolveRollingLeaveTypes } from "@/src/modules/hr/services/rolling-leave-cycles";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * CHANGE can be applied. SAME needs nothing. The rest are left alone:
 * CONTRACT has its own days on the contract, ACCRUES builds up through the
 * year, OVERDRAWN would leave less than nothing, NONE fits no amount, and
 * DATES is a balance whose dates are not a leave year of the contract.
 */
export type ProfileBalanceState = "CHANGE" | "SAME" | "CONTRACT" | "ACCRUES" | "OVERDRAWN" | "NONE" | "DATES";

export type ProfileBalanceRow = {
  key: string;
  employeeId: string;
  employeeName: string;
  contractId: string;
  leaveTypeId: string;
  leaveName: string;
  /** Null: no balance yet, so one would be added. */
  balanceId: string | null;
  cycleStart: string;
  cycleEnd: string;
  leaveYearBasis: PrismaLeaveYearBasis | null;
  from: number | null;
  to: number | null;
  /** Days left after the change. */
  left: number | null;
  amountId: string | null;
  state: ProfileBalanceState;
};

const iso = (value: Date) => value.toISOString().slice(0, 10);
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * What a profile's days would make of the balances people under it hold now
 * and in later years already open. Read-only, and it never says what anyone
 * is paid. `versionId` looks at a draft instead of the version in force.
 */
export async function planProfileBalances(
  db: Db,
  input: { organizationId: string; profileId: string; today: string; versionId?: string; employeeIds?: string[] },
): Promise<ProfileBalanceRow[]> {
  const today = new Date(`${input.today}T00:00:00.000Z`);
  const versions = await db.employmentProfileVersion.findMany({
    where: { profileId: input.profileId, profile: { organizationId: input.organizationId }, ...(input.versionId ? { id: input.versionId } : { status: "ACTIVATED", effectiveFrom: { not: null } }) },
    select: {
      id: true,
      effectiveFrom: true,
      leave: { where: { isOffered: true }, select: { leaveTypeId: true, displayName: true } },
      amounts: { orderBy: { sortOrder: "asc" }, select: profileAmountSelect },
    },
  });
  const dated = versions.map((version) => ({ ...version, effectiveFrom: version.effectiveFrom ? iso(version.effectiveFrom) : input.today, amounts: version.amounts.map(toProfileAmount) }));
  if (!dated.some((version) => version.amounts.length > 0)) return [];

  const leaveTypes = await db.leaveType.findMany({ where: { organizationId: input.organizationId, isActive: true, requiresBalance: true }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }], select: { id: true, code: true, name: true, category: true } });
  const counting = await loadOrganizationLeaveCounting(db, input.organizationId);
  const people = await db.employee.findMany({
    where: {
      organizationId: input.organizationId,
      isArchived: false,
      ...staffOnlyEmployeeWhere(),
      ...(input.employeeIds ? { id: { in: input.employeeIds } } : {}),
      profileAssignments: { some: { profileId: input.profileId, startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      organizationId: true,
      employmentType: true,
      hireDate: true,
      profileAssignments: { where: { profileId: input.profileId }, select: { startsOn: true, endsOn: true } },
      contracts: {
        where: liveEmploymentContractWhere,
        orderBy: { startDate: "desc" },
        take: 1,
        select: { id: true, startDate: true, endDate: true, vacationLeaveDaysOverride: true, sickLeaveDaysOverride: true, leaveYears: { select: { yearIndex: true, vacationDays: true, additionalVacationDays: true, sickDays: true, personalDays: true } } },
      },
    },
  });

  const rows: ProfileBalanceRow[] = [];
  for (const person of people) {
    const contract = person.contracts[0];
    if (!contract) continue;
    const { modeByType } = await resolveRollingLeaveTypes(db, { id: contract.id, employeeId: person.id, startDate: contract.startDate, endDate: contract.endDate, employee: person });
    const factsOn = await loadAmountFacts(db, { contractId: contract.id, serviceStart: await loadServiceStart(db, person, counting, contract.id), serviceMonths: counting.serviceMonths });
    const balances = await db.employeeLeaveBalance.findMany({
      where: { contractId: contract.id, supersededAt: null, cycleEnd: { gte: today } },
      orderBy: { cycleStart: "asc" },
      select: { id: true, leaveTypeId: true, cycleStart: true, cycleEnd: true, leaveYearBasis: true, entitlement: true, accrued: true, availableBalance: true, profileAmountId: true },
    });
    const under = (day: string) => person.profileAssignments.some((row) => iso(row.startsOn) <= day && (row.endsOn == null || iso(row.endsOn) >= day));

    for (const type of leaveTypes) {
      const mode = modeByType.get(type.id);
      if (!mode || (mode.mode === "single" && !contract.endDate)) continue;
      const held = balances.filter((row) => row.leaveTypeId === type.id);
      const through = held.reduce((latest, row) => (row.cycleStart > latest ? row.cycleStart : latest), today);
      const windows = planLeaveCycles({ basis: mode.mode === "rolling" ? mode.basis : "CONTRACT_PERIOD", contractStart: contract.startDate, contractEnd: contract.endDate, hireDate: person.hireDate, through });
      const current = windows.find((row) => row.start <= today && row.end >= today);
      const missing = current && !held.some((row) => row.cycleStart <= current.end && row.cycleEnd >= current.start);
      const targets = [
        ...held.map((balance) => ({ balance, window: windows.find((row) => iso(row.start) === iso(balance.cycleStart) && iso(row.end) === iso(balance.cycleEnd)) ?? null })),
        ...(missing ? [{ balance: null, window: current }] : []),
      ];
      const kind = leaveKind(type);
      for (const { balance, window } of targets) {
        const start = balance?.cycleStart ?? window!.start;
        const end = balance?.cycleEnd ?? window!.end;
        const on = start > today ? start : today;
        const day = iso(on);
        // Under another profile by then: that one's own page looks after it.
        if (!under(day)) continue;
        const version = input.versionId ? dated[0]! : versionOn(dated, day);
        const offered = version?.leave.find((row) => row.leaveTypeId === type.id);
        if (!version || !offered || !version.amounts.some((row) => row.leaveTypeId === type.id)) continue;

        const typed =
          (type.code.toUpperCase() === "VAC" && contract.vacationLeaveDaysOverride != null) ||
          (type.code.toUpperCase() === "SICK" && contract.sickLeaveDaysOverride != null) ||
          contract.leaveYears.some(
            (row) =>
              (mode.mode === "single" || mode.basis !== "CONTRACT_YEAR" || row.yearIndex === contractYearIndex(contract.startDate, start)) &&
              (kind === "VACATION" ? row.vacationDays != null || row.additionalVacationDays != null : kind === "SICK" ? row.sickDays != null : kind === "PERSONAL" ? row.personalDays != null : false),
          );
        const amount: ProfileAmount | null = matchProfileAmount(version.amounts, type.id, factsOn(on));
        const to = !amount || !window
          ? null
          : mode.mode === "single"
            ? calculateContractLeaveEntitlementDays({ annualEntitlement: amount.daysPerYear, contractStart: start, contractEnd: end, prorate: amount.prorateFirstYear, prorateFinalYear: amount.prorateFinalYear, partMonths: counting.partMonths })
            : cycleEntitlementDays({ annualEntitlement: amount.daysPerYear, cycle: window, prorateFirstYear: amount.prorateFirstYear, prorateFinalYear: amount.prorateFinalYear, partMonths: counting.partMonths });
        const from = balance ? Number(balance.entitlement) : null;
        const left = to == null ? null : round(balance ? Number(balance.availableBalance) + to - from! : to);
        const state: ProfileBalanceState = typed
          ? "CONTRACT"
          : !window
            ? "DATES"
            : !amount
              ? "NONE"
              : from != null && round(from) === round(to!)
                ? "SAME"
                : balance && Number(balance.accrued) !== 0
                  ? "ACCRUES"
                  : left! < 0
                    ? "OVERDRAWN"
                    : "CHANGE";
        rows.push({
          key: balance?.id ?? `${contract.id}:${type.id}`,
          employeeId: person.id,
          employeeName: `${person.preferredName || person.firstName} ${person.lastName}`.trim(),
          contractId: contract.id,
          leaveTypeId: type.id,
          leaveName: offered.displayName ?? type.name,
          balanceId: balance?.id ?? null,
          cycleStart: iso(start),
          cycleEnd: iso(end),
          leaveYearBasis: balance?.leaveYearBasis ?? (mode.mode === "rolling" ? mode.basis : null),
          from,
          to,
          left,
          amountId: amount?.id ?? null,
          state,
        });
      }
    }
  }
  return rows;
}

export class ProfileBalancesChanged extends Error {}

/**
 * Give the chosen balances the profile's days. Only what was shown: anything
 * that moved since is refused, and then nothing at all is changed. Each one
 * gets a ledger line. Days taken, booked, carried or adjusted are untouched.
 */
export async function applyProfileBalances(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; profileId: string; profileName: string; today: string; actorUserId: string; chosen: { key: string; employeeId: string; from: number | null; to: number }[] },
): Promise<ProfileBalanceRow[]> {
  const employeeIds = [...new Set(input.chosen.map((row) => row.employeeId))].sort();
  for (const employeeId of employeeIds) await lockAdvisoryXact(tx, "leave-days", employeeId);
  const now = new Map((await planProfileBalances(tx, { organizationId: input.organizationId, profileId: input.profileId, today: input.today, employeeIds })).map((row) => [row.key, row]));
  const applied: ProfileBalanceRow[] = [];
  for (const wanted of input.chosen) {
    const row = now.get(wanted.key);
    if (!row || row.state !== "CHANGE" || row.employeeId !== wanted.employeeId || row.from !== wanted.from || row.to !== wanted.to) {
      throw new ProfileBalancesChanged(`${row ? `${row.employeeName}'s ${row.leaveName}` : "One of these balances"} has changed since this page was opened.`);
    }
    const to = new Prisma.Decimal(row.to!);
    let balanceId = row.balanceId;
    let before = new Prisma.Decimal(0);
    let after = to;
    if (balanceId) {
      const held = await tx.employeeLeaveBalance.findUniqueOrThrow({ where: { id: balanceId }, select: { entitlement: true, availableBalance: true } });
      before = held.availableBalance;
      after = before.plus(to).minus(held.entitlement);
      const saved = await tx.employeeLeaveBalance.updateMany({
        where: { id: balanceId, entitlement: held.entitlement, availableBalance: before, supersededAt: null },
        data: { entitlement: to, availableBalance: after, profileAmountId: row.amountId, lastCalculatedAt: new Date() },
      });
      if (saved.count !== 1 || after.isNegative()) throw new ProfileBalancesChanged(`${row.employeeName}'s ${row.leaveName} has changed since this page was opened.`);
    } else {
      const made = await tx.employeeLeaveBalance.create({
        data: { employeeId: row.employeeId, contractId: row.contractId, leaveTypeId: row.leaveTypeId, cycleStart: new Date(`${row.cycleStart}T00:00:00.000Z`), cycleEnd: new Date(`${row.cycleEnd}T00:00:00.000Z`), entitlement: to, availableBalance: to, leaveYearBasis: row.leaveYearBasis, profileAmountId: row.amountId, lastCalculatedAt: new Date() },
        select: { id: true },
      });
      balanceId = made.id;
    }
    await tx.leaveBalanceTransaction.create({
      data: {
        employeeId: row.employeeId,
        contractId: row.contractId,
        leaveTypeId: row.leaveTypeId,
        leaveBalanceId: balanceId,
        transactionType: LeaveBalanceTransactionType.ENTITLEMENT,
        quantity: after.minus(before),
        balanceBefore: before,
        balanceAfter: after,
        effectiveDate: new Date(`${input.today}T00:00:00.000Z`),
        referenceType: "EMPLOYMENT_PROFILE",
        referenceId: input.profileId,
        description: `${row.leaveName} set to ${row.to} days for ${row.cycleStart} to ${row.cycleEnd} from the employment profile "${input.profileName}"${row.from == null ? "" : ` (was ${row.from})`}.`,
        createdByUserId: input.actorUserId,
      },
    });
    applied.push(row);
  }
  return applied;
}
