/**
 * Contract-year leave maths (pure, client-safe).
 *
 * A fixed-term contract on the CONTRACT_YEAR leave year has one leave cycle
 * per contract year (each anniversary of the contract start, inside the
 * contract). Each year has its own allowance. At the end of each contract year
 * the leave type's year-end settings decide what carries into the next
 * contract year; at the end of the contract everything unused is lost.
 *
 * Used by the conversion dry-run / apply script (to place leave already taken
 * on whole-contract balances into the right contract year) and by the year-end
 * preview. Matches the carry-forward job (planCarryForward).
 */

import {
  carryForwardExpiryOn,
  isCarryForwardExpired,
  planCarryForward,
  unusedCarriedDays,
} from "@/src/modules/hr/lib/leave-accrual";
import {
  cycleEntitlementDays,
  planLeaveCycles,
  utcDay,
  type LeaveCycleWindow,
} from "@/src/modules/hr/lib/leave-year";

export type LeaveKind = "VACATION" | "SICK" | "PERSONAL" | "OTHER";

/** Vacation / sick / personal by category, falling back to the usual codes. */
export function leaveKind(input: { category: string; code: string }): LeaveKind {
  const category = input.category.toUpperCase();
  const code = input.code.toUpperCase();
  if (category === "VACATION" || code === "VAC") return "VACATION";
  if (category === "SICK" || code === "SICK") return "SICK";
  if (category === "PERSONAL" || code === "PERSONAL" || code === "PERS") {
    return "PERSONAL";
  }
  return "OTHER";
}

export function roundDays(value: number): number {
  return Math.round(value * 100) / 100;
}

export type ContractYearCycle = LeaveCycleWindow & {
  /** 1-based contract year. */
  index: number;
  /** Last contract year: unused leave is lost when it ends. */
  isLast: boolean;
};

/** Every contract year of a fixed-term contract, first to last. */
export function contractYearCycles(input: {
  contractStart: Date;
  contractEnd: Date;
}): ContractYearCycle[] {
  const cycles = planLeaveCycles({
    basis: "CONTRACT_YEAR",
    contractStart: input.contractStart,
    contractEnd: input.contractEnd,
    through: input.contractEnd,
  });
  return cycles.map((cycle, i) => ({
    ...cycle,
    index: i + 1,
    isLast: i === cycles.length - 1,
  }));
}

export type ContractYearRowDays = {
  yearIndex: number;
  vacationDays: number | null;
  additionalVacationDays: number | null;
  sickDays: number | null;
  personalDays: number | null;
};

export type GrantSource = "contract year" | "contract" | "rule";

/**
 * One contract year's allowance for a leave type:
 * 1. the contract's leave-year row for that year (vacation includes the
 *    additional days), else
 * 2. the contract's own vacation / sick days (per year), else
 * 3. the organisation's entitlement rule.
 * A part year at the end of the contract is pro-rated by months when the rule
 * pro-rates the final year (no rule: pro-rated).
 */
export function contractYearGrant(input: {
  kind: LeaveKind;
  cycle: Pick<LeaveCycleWindow, "start" | "end" | "partialStart" | "partialEnd">;
  yearRow: ContractYearRowDays | null | undefined;
  /** Contract-level days per year (vacation / sick override columns). */
  contractDays: number | null | undefined;
  rule:
    | {
        annualEntitlement: number;
        prorateFirstYear: boolean;
        prorateFinalYear: boolean;
        /** False for monthly / per-pay-period accrual (nothing up front). */
        upfront: boolean;
      }
    | null
    | undefined;
  /** How a part month counts (Leave year settings). */
  partMonths?: "WHOLE_MONTH" | "BY_DAYS";
}): { days: number; source: GrantSource } | null {
  const row = input.yearRow;
  let yearDays: number | null = null;
  if (row) {
    if (input.kind === "VACATION") {
      if (row.vacationDays != null || row.additionalVacationDays != null) {
        yearDays =
          (row.vacationDays ?? 0) +
          Math.max(0, row.additionalVacationDays ?? 0);
      }
    } else if (input.kind === "SICK") {
      yearDays = row.sickDays;
    } else if (input.kind === "PERSONAL") {
      yearDays = row.personalDays;
    }
  }

  const prorate = {
    prorateFirstYear: input.rule?.prorateFirstYear ?? true,
    prorateFinalYear: input.rule?.prorateFinalYear ?? true,
    partMonths: input.partMonths,
  };

  if (yearDays != null) {
    return {
      days: cycleEntitlementDays({
        annualEntitlement: yearDays,
        cycle: input.cycle,
        ...prorate,
      }),
      source: "contract year",
    };
  }
  if (input.contractDays != null && input.kind !== "PERSONAL") {
    return {
      days: cycleEntitlementDays({
        annualEntitlement: input.contractDays,
        cycle: input.cycle,
        ...prorate,
      }),
      source: "contract",
    };
  }
  if (input.rule) {
    return {
      days: input.rule.upfront
        ? cycleEntitlementDays({
            annualEntitlement: input.rule.annualEntitlement,
            cycle: input.cycle,
            ...prorate,
          })
        : 0,
      source: "rule",
    };
  }
  return null;
}

export type LeaveUsageDay = {
  /** Day of leave (UTC). */
  date: Date;
  quantity: number;
  bucket: "taken" | "reserved";
  requestId?: string;
};

export type DatedQuantity = { date: Date; quantity: number };

export type CarryRules = {
  carryForwardAllowed: boolean;
  carryForwardLimit: number | null;
  carryForwardExpiryDays: number | null;
};

export type ContractYearPlanYear = {
  index: number;
  start: Date;
  end: Date;
  partial: boolean;
  isLast: boolean;
  /** This year has started by `asOf` (its balance exists / is created). */
  open: boolean;
  /** This year has ended before `asOf` (closed at year end). */
  ended: boolean;
  grant: number;
  grantSource: GrantSource | null;
  /** Carried in from the previous contract year. */
  carriedIn: number;
  /** Carried-in days that expired (carry expiry window). */
  carriedInExpired: number;
  /** Opening balance, earlier carry from another contract, adjustments, accruals. */
  other: number;
  taken: number;
  reserved: number;
  /** Left now (open year) or when the year ended, before year end. */
  left: number;
  /** At year end: carried into the next contract year. */
  carriedOut: number;
  /** At year end: lost (not carried, or the contract ended). */
  lost: number;
  /** Year ended with leave still reserved: the job leaves it for HR. */
  heldForReserved: boolean;
};

export type ContractYearPlan = {
  years: ContractYearPlanYear[];
  /** Leave that could not be dated to a contract year (booked in the current year). */
  undatedTaken: number;
  undatedReserved: number;
  warnings: string[];
};

function inCycle(date: Date, cycle: { start: Date; end: Date }): boolean {
  const t = utcDay(date).getTime();
  return t >= cycle.start.getTime() && t <= cycle.end.getTime();
}

/** Index into `cycles` for a date, clamped to the first / last year. */
function yearPosition(
  cycles: { start: Date; end: Date }[],
  date: Date,
): number {
  const t = utcDay(date).getTime();
  if (t < cycles[0].start.getTime()) return 0;
  const found = cycles.findIndex((cycle) => inCycle(date, cycle));
  return found >= 0 ? found : cycles.length - 1;
}

/**
 * Split one leave type of one contract into contract years: allowance per
 * year, leave placed in the year its days fall in, carry and loss at each
 * year end (up to `asOf`), and loss at the contract end.
 *
 * `ledgerTaken` / `ledgerReserved` are the whole-contract row's totals; any
 * part not explained by `usage` is booked in the year containing `asOf` and
 * reported in the warnings.
 */
export function planContractYearLeave(input: {
  kind: LeaveKind;
  cycles: ContractYearCycle[];
  grants: ({ days: number; source: GrantSource } | null)[];
  rules: CarryRules;
  usage: LeaveUsageDay[];
  /** Opening balance and carry from earlier contracts: year 1. */
  openingAndCarried: number;
  /** Adjustments / accruals, dated. */
  dated: DatedQuantity[];
  ledgerTaken: number;
  ledgerReserved: number;
  asOf: Date;
}): ContractYearPlan {
  const asOf = utcDay(input.asOf);
  const cycles = input.cycles;
  const warnings: string[] = [];
  if (cycles.length === 0) {
    return { years: [], undatedTaken: 0, undatedReserved: 0, warnings };
  }

  const taken = cycles.map(() => 0);
  const reserved = cycles.map(() => 0);
  const other = cycles.map(() => 0);
  other[0] += input.openingAndCarried;
  // Leave used on or after the day carried days are lost, per year.
  const usedLate = cycles.map(() => 0);
  const carryDays = input.rules.carryForwardExpiryDays;

  for (const day of input.usage) {
    if (!Number.isFinite(day.quantity) || day.quantity === 0) continue;
    const pos = yearPosition(cycles, day.date);
    if (day.bucket === "taken") taken[pos] += day.quantity;
    else reserved[pos] += day.quantity;
    if (carryDays != null && carryDays > 0 && utcDay(day.date) >= carryForwardExpiryOn(cycles[pos].start, carryDays)) {
      usedLate[pos] += day.quantity;
    }
  }
  for (const item of input.dated) {
    if (!Number.isFinite(item.quantity) || item.quantity === 0) continue;
    other[yearPosition(cycles, item.date)] += item.quantity;
  }

  const currentPos = yearPosition(cycles, asOf);
  const undatedTaken = roundDays(
    input.ledgerTaken - taken.reduce((a, b) => a + b, 0),
  );
  const undatedReserved = roundDays(
    input.ledgerReserved - reserved.reduce((a, b) => a + b, 0),
  );
  if (undatedTaken !== 0) {
    taken[currentPos] += undatedTaken;
    warnings.push(
      `${undatedTaken} day(s) taken are not linked to dated requests; counted in contract year ${currentPos + 1}.`,
    );
  }
  if (undatedReserved !== 0) {
    reserved[currentPos] += undatedReserved;
    warnings.push(
      `${undatedReserved} day(s) reserved are not linked to dated requests; counted in contract year ${currentPos + 1}.`,
    );
  }

  const years: ContractYearPlanYear[] = [];
  let carry = 0;

  cycles.forEach((cycle, pos) => {
    const open = cycle.start.getTime() <= asOf.getTime() || pos === 0;
    const ended = cycle.end.getTime() < asOf.getTime();
    const grant = input.grants[pos];
    const carriedIn = roundDays(carry);

    // Carried days that outlive the carry window expire (job parity).
    let carriedInExpired = 0;
    const leftBeforeExpiry =
      (grant?.days ?? 0) + carriedIn + other[pos] - taken[pos] - reserved[pos];
    if (
      carriedIn > 0 &&
      isCarryForwardExpired({
        cycleStart: cycle.start,
        carryForwardExpiryDays: input.rules.carryForwardExpiryDays,
        asOf,
      })
    ) {
      carriedInExpired = roundDays(
        unusedCarriedDays({
          carriedForward: carriedIn,
          used: taken[pos] + reserved[pos] - usedLate[pos],
          available: leftBeforeExpiry,
        }),
      );
    }

    const left = roundDays(leftBeforeExpiry - carriedInExpired);
    let carriedOut = 0;
    let lost = 0;
    let heldForReserved = false;

    if (ended) {
      if (reserved[pos] > 0) {
        heldForReserved = true;
        warnings.push(
          `Contract year ${pos + 1} ended with ${roundDays(reserved[pos])} day(s) still reserved; its year end waits for HR.`,
        );
      } else if (cycle.isLast) {
        lost = roundDays(Math.max(0, left));
      } else {
        const plan = planCarryForward({
          availableBalance: Math.max(0, left),
          carryForwardAllowed: input.rules.carryForwardAllowed,
          carryForwardLimit: input.rules.carryForwardLimit,
        });
        carriedOut = roundDays(plan.carryQuantity);
        lost = roundDays(plan.expireQuantity);
      }
    }

    if (grant == null && carriedIn === 0 && taken[pos] === 0) {
      warnings.push(
        `No allowance found for contract year ${pos + 1} (no contract leave-year days and no entitlement rule).`,
      );
    }

    years.push({
      index: cycle.index,
      start: cycle.start,
      end: cycle.end,
      partial: cycle.partialStart || cycle.partialEnd,
      isLast: cycle.isLast,
      open,
      ended,
      grant: grant?.days ?? 0,
      grantSource: grant?.source ?? null,
      carriedIn,
      carriedInExpired,
      other: roundDays(other[pos]),
      taken: roundDays(taken[pos]),
      reserved: roundDays(reserved[pos]),
      left,
      carriedOut,
      lost,
      heldForReserved,
    });

    carry = carriedOut;
  });

  return { years, undatedTaken, undatedReserved, warnings };
}

/**
 * The carry rules the owner set for contract staff: vacation carries in full
 * to the next contract year (no cap, no time limit inside the contract); sick
 * and personal leave do not carry.
 */
export function ownerContractYearCarryRules(kind: LeaveKind): CarryRules | null {
  if (kind === "VACATION") {
    return {
      carryForwardAllowed: true,
      carryForwardLimit: null,
      carryForwardExpiryDays: null,
    };
  }
  if (kind === "SICK" || kind === "PERSONAL") {
    return {
      carryForwardAllowed: false,
      carryForwardLimit: null,
      carryForwardExpiryDays: null,
    };
  }
  return null;
}

/** Differences between a leave type's year-end settings and the owner's rules. */
export function carryRuleMismatches(
  kind: LeaveKind,
  actual: CarryRules,
): string[] {
  const want = ownerContractYearCarryRules(kind);
  if (!want) return [];
  const problems: string[] = [];
  if (actual.carryForwardAllowed !== want.carryForwardAllowed) {
    problems.push(
      want.carryForwardAllowed
        ? `"Unused leave carries over to the next year" must be on`
        : `"Unused leave carries over to the next year" must be off`,
    );
  }
  if (want.carryForwardAllowed && actual.carryForwardLimit != null) {
    problems.push(
      `"Most days carried into the next year" must be blank (now ${actual.carryForwardLimit})`,
    );
  }
  if (want.carryForwardAllowed && actual.carryForwardExpiryDays != null) {
    problems.push(
      `"Carried leave must be used within (days)" must be blank (now ${actual.carryForwardExpiryDays})`,
    );
  }
  return problems;
}

/** Split a request's per-day quantities so they add up to `total` (slices). */
export function scaleUsageDays(
  days: { date: Date; quantity: number }[],
  total: number,
): { date: Date; quantity: number }[] {
  const sum = days.reduce((acc, day) => acc + day.quantity, 0);
  if (sum <= 0 || !Number.isFinite(total)) return [];
  let assigned = 0;
  return days.map((day, i) => {
    const quantity =
      i === days.length - 1
        ? roundDays(total - assigned)
        : roundDays((day.quantity * total) / sum);
    assigned += quantity;
    return { date: day.date, quantity };
  });
}
