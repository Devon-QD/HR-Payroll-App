/**
 * Organisation leave rules (DomainSetting `leave.rules`) and the pure checks
 * that use them. No Prisma here.
 */

export const LEAVE_RULES_SETTING_CODE = "leave.rules";

/**
 * Whether personal leave also comes out of vacation leave.
 * - CONTRACT: each contract year decides (personal days set on the contract
 *   year = taken from vacation). This was the only behaviour before.
 * - ALWAYS: every personal leave day is also taken off vacation.
 * - NEVER: personal leave is its own balance and never touches vacation.
 */
export type PersonalFromVacationMode = "CONTRACT" | "ALWAYS" | "NEVER";

export const PERSONAL_FROM_VACATION_MODES: readonly PersonalFromVacationMode[] = [
  "CONTRACT",
  "ALWAYS",
  "NEVER",
];

export const PERSONAL_FROM_VACATION_LABELS: Record<PersonalFromVacationMode, string> = {
  CONTRACT: "As set on each contract year",
  ALWAYS: "Yes, always taken from vacation leave",
  NEVER: "No, personal leave is separate",
};

export type LeaveRulesSettings = {
  personalFromVacation: PersonalFromVacationMode;
};

export const DEFAULT_LEAVE_RULES: LeaveRulesSettings = {
  personalFromVacation: "CONTRACT",
};

export function isPersonalFromVacationMode(value: unknown): value is PersonalFromVacationMode {
  return typeof value === "string" && (PERSONAL_FROM_VACATION_MODES as readonly string[]).includes(value);
}

export function parseLeaveRulesSettings(value: unknown): LeaveRulesSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_LEAVE_RULES };
  }
  const record = value as Record<string, unknown>;
  return {
    personalFromVacation: isPersonalFromVacationMode(record.personalFromVacation)
      ? record.personalFromVacation
      : DEFAULT_LEAVE_RULES.personalFromVacation,
  };
}

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function isoDay(value: Date): string {
  return startOfUtcDay(value).toISOString().slice(0, 10);
}

/** Months of 1–120 are allowed; anything else means no waiting period. */
export function parseWaitBeforeUseMonths(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number <= 0) return null;
  return Math.min(number, 120);
}

/**
 * First day the leave can be taken: the contract start plus the waiting
 * months (same day of the month; a short month uses its last day).
 * Null when there is no waiting period.
 */
export function leaveUsableFrom(contractStart: Date, waitBeforeUseMonths: number | null | undefined): Date | null {
  const months = parseWaitBeforeUseMonths(waitBeforeUseMonths);
  if (months == null) return null;
  const start = startOfUtcDay(contractStart);
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay)));
}

/**
 * Null when the leave may start on `leaveStart`; otherwise the message that
 * says when it can be taken.
 */
export function waitingPeriodMessage(input: {
  leaveTypeName: string;
  contractStart: Date;
  waitBeforeUseMonths: number | null | undefined;
  leaveStart: Date;
  waived?: boolean;
}): string | null {
  if (input.waived) return null;
  const usableFrom = leaveUsableFrom(input.contractStart, input.waitBeforeUseMonths);
  if (!usableFrom) return null;
  if (startOfUtcDay(input.leaveStart).getTime() >= usableFrom.getTime()) return null;
  const months = parseWaitBeforeUseMonths(input.waitBeforeUseMonths)!;
  return (
    `${input.leaveTypeName} can only be taken after ${months} month${months === 1 ? "" : "s"} of the contract, ` +
    `from ${isoDay(usableFrom)}. HR can record an override with the reason and authority if it must be taken earlier.`
  );
}

export type CarriedOverExpiryAlert = {
  /** Carried-over days still unused that will be lost. */
  atRiskDays: number;
  /** Last day the carried-over days can be used (the day before they are lost). */
  takeByIso: string;
  /** Day the carried-over days are lost. */
  expiresOnIso: string;
  daysUntilExpiry: number;
  isUrgent: boolean;
};

/**
 * Carried-over (rolled-over) leave that is still unused and reaches its
 * take-by date within the notice window. Leave taken first uses the
 * carried-over days, so only min(carried over, available) is at risk.
 */
export function evaluateCarriedOverExpiryAlert(input: {
  carriedForward: string | number;
  availableBalance: string | number;
  expiresOn: Date | null;
  asOf: Date;
  noticeDays: number;
}): CarriedOverExpiryAlert | null {
  if (!input.expiresOn) return null;
  const carried = Number(input.carriedForward);
  const available = Number(input.availableBalance);
  if (!Number.isFinite(carried) || !Number.isFinite(available)) return null;
  const atRisk = Math.min(carried, available);
  if (atRisk <= 0) return null;
  const today = startOfUtcDay(input.asOf);
  const expiresOn = startOfUtcDay(input.expiresOn);
  const daysUntilExpiry = Math.round((expiresOn.getTime() - today.getTime()) / 86_400_000);
  if (daysUntilExpiry < 0 || daysUntilExpiry > input.noticeDays) return null;
  const takeBy = new Date(expiresOn);
  takeBy.setUTCDate(takeBy.getUTCDate() - 1);
  return {
    atRiskDays: Number(atRisk.toFixed(2)),
    takeByIso: isoDay(takeBy),
    expiresOnIso: isoDay(expiresOn),
    daysUntilExpiry,
    isUrgent: daysUntilExpiry <= 7,
  };
}

export const CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE = "Carried-over leave must be taken or it will be lost";

export function formatCarriedOverExpiryMessage(
  alert: CarriedOverExpiryAlert,
  options: { leaveTypeName: string; employeeName?: string },
): string {
  const days = Number.isInteger(alert.atRiskDays) ? String(alert.atRiskDays) : alert.atRiskDays.toFixed(2);
  const who = options.employeeName ? `${options.employeeName} has` : "You have";
  const take = options.employeeName ? "They must be taken" : "Take them";
  return (
    `${who} ${days} day(s) of ${options.leaveTypeName.toLowerCase()} carried over from last year. ` +
    `${take} by ${alert.takeByIso}, or they will be lost.`
  );
}

export type LeaveMovePlan =
  | { ok: true; quantity: number; takenOffSource: number; restoredFromLost: number }
  | { ok: false; message: string };

/**
 * Days moved by an override from one balance to another. Days still unused on
 * the source come off it first; the rest must be days the source already lost
 * (expired at its year or contract end). Never more than both together.
 */
export function planLeaveMove(input: {
  quantity: number;
  sourceAvailable: number;
  sourceLost: number;
}): LeaveMovePlan {
  const quantity = Number(input.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, message: "Enter the number of days to move (more than 0)." };
  }
  if (Math.round(quantity * 100) !== quantity * 100) {
    return { ok: false, message: "Days can have at most two decimal places." };
  }
  const unused = Math.max(0, Number(input.sourceAvailable) || 0);
  const lost = Math.max(0, Number(input.sourceLost) || 0);
  const most = Number((unused + lost).toFixed(2));
  if (quantity > most) {
    return {
      ok: false,
      message: `Only ${most} day(s) can be moved from that balance (${unused} unused, ${lost} lost).`,
    };
  }
  const takenOffSource = Number(Math.min(quantity, unused).toFixed(2));
  return {
    ok: true,
    quantity,
    takenOffSource,
    restoredFromLost: Number((quantity - takenOffSource).toFixed(2)),
  };
}

/** Reason and authority are both required and kept short enough to show. */
export function validateOverrideText(input: { reason: string; authority: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.reason.trim().length < 5) errors.reason = "Give the reason (at least 5 characters).";
  if (input.reason.length > 1000) errors.reason = "Keep the reason under 1000 characters.";
  if (input.authority.trim().length < 2) errors.authority = "Say who or what authorised it.";
  if (input.authority.length > 300) errors.authority = "Keep the authority under 300 characters.";
  return errors;
}

export type LeaveYouCanTakeInput = {
  leaveTypeId: string;
  leaveTypeName: string;
  category: string;
  available: number;
  /** ISO day the waiting period ends; null: no wait (or waived). */
  usableFrom: string | null;
};

export type LeaveYouCanTakeItem = {
  leaveTypeId: string;
  leaveTypeName: string;
  /** Days that can be applied for now (personal: the lower of personal and vacation when it comes out of vacation). */
  canApplyFor: number;
  /** Waiting period still running: the ISO day applications open. */
  opensOn: string | null;
  daysUntilOpen: number | null;
  /** Personal leave limited by the vacation balance. */
  limitedByVacation: boolean;
};

/**
 * "Leave you can take" card: for each leave type, whether the person can
 * apply now and how many days. Pure: the loader passes the same figures the
 * leave request form checks.
 */
export function buildLeaveYouCanTake(input: {
  rows: LeaveYouCanTakeInput[];
  personalTakesFromVacation: boolean;
  asOf: Date;
}): LeaveYouCanTakeItem[] {
  const today = startOfUtcDay(input.asOf).getTime();
  const vacation = input.rows.find((row) => row.category === "VACATION");
  return input.rows.map((row) => {
    const opensAt = row.usableFrom ? Date.parse(`${row.usableFrom}T00:00:00.000Z`) : null;
    const waiting = opensAt != null && opensAt > today;
    // Personal leave that comes out of vacation also waits for vacation.
    const vacationOpens =
      row.category === "PERSONAL" && input.personalTakesFromVacation && vacation?.usableFrom
        ? Date.parse(`${vacation.usableFrom}T00:00:00.000Z`)
        : null;
    const vacationWaiting = vacationOpens != null && vacationOpens > today;
    const opens = waiting || vacationWaiting ? Math.max(waiting ? opensAt! : 0, vacationWaiting ? vacationOpens! : 0) : null;
    let canApplyFor = Math.max(0, row.available);
    let limitedByVacation = false;
    if (row.category === "PERSONAL" && input.personalTakesFromVacation && vacation) {
      const vacationLeft = Math.max(0, vacation.available);
      if (vacationLeft < canApplyFor) {
        canApplyFor = vacationLeft;
        limitedByVacation = true;
      }
    }
    return {
      leaveTypeId: row.leaveTypeId,
      leaveTypeName: row.leaveTypeName,
      canApplyFor: opens != null ? 0 : Number(canApplyFor.toFixed(2)),
      opensOn: opens != null ? new Date(opens).toISOString().slice(0, 10) : null,
      daysUntilOpen: opens != null ? Math.round((opens - today) / 86_400_000) : null,
      limitedByVacation,
    };
  });
}

export const LEAVE_NOW_OPEN_NOTIFICATION_TITLE = "Leave can now be applied for";
