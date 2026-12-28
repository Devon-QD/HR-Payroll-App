import { unusedCarriedDays } from "@/src/modules/hr/lib/leave-accrual";
/**
 * Organisation leave rules (DomainSetting `leave.rules`) and the pure checks
 * that use them. No Prisma here.
 */

export const LEAVE_RULES_SETTING_CODE = "leave.rules";

/**
 * Whether personal leave also comes out of vacation leave.
 * - FIRST_MONTHS: personal leave is a provision for the first months of each
 *   contract (12 by default), before vacation can be taken. Those days come
 *   off vacation; after that, personal leave either stops or is separate.
 * - CONTRACT: each contract year decides (personal days set on the contract
 *   year = taken from vacation). This was the only behaviour before.
 * - ALWAYS: every personal leave day is also taken off vacation.
 * - NEVER: personal leave is its own balance and never touches vacation.
 */
export type PersonalFromVacationMode = "FIRST_MONTHS" | "CONTRACT" | "ALWAYS" | "NEVER";

export const PERSONAL_FROM_VACATION_MODES: readonly PersonalFromVacationMode[] = [
  "FIRST_MONTHS",
  "CONTRACT",
  "ALWAYS",
  "NEVER",
];

export const PERSONAL_FROM_VACATION_LABELS: Record<PersonalFromVacationMode, string> = {
  FIRST_MONTHS: "Only in the first months of a contract, taken from vacation leave",
  CONTRACT: "As set on each contract year",
  ALWAYS: "Yes, always taken from vacation leave",
  NEVER: "No, personal leave is separate",
};

/** After the first months: personal leave stops, or carries on as its own balance. */
export type PersonalAfterFirstMonths = "NOT_ALLOWED" | "SEPARATE";

export const PERSONAL_AFTER_FIRST_MONTHS_LABELS: Record<PersonalAfterFirstMonths, string> = {
  NOT_ALLOWED: "Personal leave can no longer be taken (the person uses vacation leave)",
  SEPARATE: "Personal leave can still be taken, as its own balance",
};

export const PERSONAL_FIRST_MONTHS_DEFAULT = 12;
export const PERSONAL_FIRST_MONTHS_MIN = 1;
export const PERSONAL_FIRST_MONTHS_MAX = 120;

/**
 * Leave asked for with less notice than the leave type requires:
 * - REFUSE: not allowed (the behaviour before).
 * - WITH_REASON: allowed when the person says why; HR uses the reason to
 *   decide. shortNoticeMinimumDays still applies (0 = any notice).
 */
export type ShortNoticeMode = "REFUSE" | "WITH_REASON";

export const SHORT_NOTICE_LABELS: Record<ShortNoticeMode, string> = {
  REFUSE: "No, refuse requests with less notice",
  WITH_REASON: "Yes, if they give a reason for the short notice",
};

/**
 * When sick leave can be entered. Nobody knows ahead that they will be sick,
 * so by default a sick day is entered only once it has passed.
 */
export type SickLeaveEntry = "AFTER_DAY" | "FROM_DAY" | "ANY_TIME";

export const SICK_LEAVE_ENTRY_LABELS: Record<SickLeaveEntry, string> = {
  AFTER_DAY: "Only after the day has passed",
  FROM_DAY: "On the day itself, or after",
  ANY_TIME: "At any time, also for days ahead",
};

export function isSickLeaveEntry(value: unknown): value is SickLeaveEntry {
  return typeof value === "string" && Object.hasOwn(SICK_LEAVE_ENTRY_LABELS, value);
}

/**
 * Null when leave ending on `endDate` can be entered on `today` (both
 * YYYY-MM-DD, organisation time); otherwise why not. Only sick leave is asked.
 */
export function sickLeaveAheadMessage(input: {
  category: string | null | undefined;
  entry: SickLeaveEntry;
  endDate: string;
  today: string;
}): string | null {
  if (input.category !== "SICK" || input.entry === "ANY_TIME") return null;
  if (input.entry === "FROM_DAY") {
    return input.endDate > input.today
      ? "Sick leave can't be entered for days ahead. The last day can be today at the latest."
      : null;
  }
  return input.endDate >= input.today
    ? "Sick leave can only be entered after the day has passed. The last day must be before today."
    : null;
}

export const SHORT_NOTICE_REASON_MIN_LENGTH = 10;
export const SHORT_NOTICE_REASON_MAX_LENGTH = 1000;
export const SHORT_NOTICE_MINIMUM_DAYS_MAX = 365;

export type LeaveRulesSettings = {
  /** Less notice than the leave type asks for. */
  shortNotice: ShortNoticeMode;
  /** WITH_REASON: fewest days' notice accepted even with a reason (0 = any). */
  shortNoticeMinimumDays: number;
  /** How soon a day of sick leave can be entered. */
  sickLeaveEntry: SickLeaveEntry;
  personalFromVacation: PersonalFromVacationMode;
  /** FIRST_MONTHS only: how many months from the contract start. */
  personalFirstMonths: number;
  /** FIRST_MONTHS only: what happens after those months. */
  personalAfterFirstMonths: PersonalAfterFirstMonths;
  /**
   * Requests of the same kind of leave separated by no more than this many
   * days back at work count as one absence (document rules).
   */
  absenceGapDays: number;
  /** WORKING: weekends and holidays in the gap are not counted; CALENDAR: every day is. */
  absenceGapBasis: AbsenceGapBasis;
  /** A second person checks a new policy version before it is activated. */
  secondCheck: boolean;
  /** Officers deciding sick leave may open its documents (medical certificates). */
  officersSeeSickDocuments: boolean;
};

export type AbsenceGapBasis = "WORKING" | "CALENDAR";

export const ABSENCE_GAP_BASIS_LABELS: Record<AbsenceGapBasis, string> = {
  WORKING: "Working days (weekends and public holidays in between don't count)",
  CALENDAR: "Calendar days (every day in between counts)",
};

export const ABSENCE_GAP_DAYS_DEFAULT = 2;
export const ABSENCE_GAP_DAYS_MAX = 30;

export function isAbsenceGapBasis(value: unknown): value is AbsenceGapBasis {
  return value === "WORKING" || value === "CALENDAR";
}

/** Whole days 0–30; anything else is null. */
export function parseAbsenceGapDays(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < 0 || number > ABSENCE_GAP_DAYS_MAX) return null;
  return number;
}

export const DEFAULT_LEAVE_RULES: LeaveRulesSettings = {
  shortNotice: "REFUSE",
  shortNoticeMinimumDays: 0,
  sickLeaveEntry: "AFTER_DAY",
  personalFromVacation: "CONTRACT",
  personalFirstMonths: PERSONAL_FIRST_MONTHS_DEFAULT,
  personalAfterFirstMonths: "NOT_ALLOWED",
  absenceGapDays: ABSENCE_GAP_DAYS_DEFAULT,
  absenceGapBasis: "WORKING",
  secondCheck: false,
  officersSeeSickDocuments: true,
};

export function isPersonalFromVacationMode(value: unknown): value is PersonalFromVacationMode {
  return typeof value === "string" && (PERSONAL_FROM_VACATION_MODES as readonly string[]).includes(value);
}

export function isShortNoticeMode(value: unknown): value is ShortNoticeMode {
  return value === "REFUSE" || value === "WITH_REASON";
}

/** Whole days 0–365; anything else is null. */
export function parseShortNoticeMinimumDays(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < 0 || number > SHORT_NOTICE_MINIMUM_DAYS_MAX) return null;
  return number;
}

export function isPersonalAfterFirstMonths(value: unknown): value is PersonalAfterFirstMonths {
  return value === "NOT_ALLOWED" || value === "SEPARATE";
}

/** Whole months 1–120; anything else is null. */
export function parsePersonalFirstMonths(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < PERSONAL_FIRST_MONTHS_MIN || number > PERSONAL_FIRST_MONTHS_MAX) {
    return null;
  }
  return number;
}

export function parseLeaveRulesSettings(value: unknown): LeaveRulesSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_LEAVE_RULES };
  }
  const record = value as Record<string, unknown>;
  return {
    shortNotice: isShortNoticeMode(record.shortNotice) ? record.shortNotice : DEFAULT_LEAVE_RULES.shortNotice,
    shortNoticeMinimumDays:
      parseShortNoticeMinimumDays(record.shortNoticeMinimumDays) ?? DEFAULT_LEAVE_RULES.shortNoticeMinimumDays,
    sickLeaveEntry: isSickLeaveEntry(record.sickLeaveEntry) ? record.sickLeaveEntry : DEFAULT_LEAVE_RULES.sickLeaveEntry,
    personalFromVacation: isPersonalFromVacationMode(record.personalFromVacation)
      ? record.personalFromVacation
      : DEFAULT_LEAVE_RULES.personalFromVacation,
    personalFirstMonths:
      parsePersonalFirstMonths(record.personalFirstMonths) ?? DEFAULT_LEAVE_RULES.personalFirstMonths,
    personalAfterFirstMonths: isPersonalAfterFirstMonths(record.personalAfterFirstMonths)
      ? record.personalAfterFirstMonths
      : DEFAULT_LEAVE_RULES.personalAfterFirstMonths,
    absenceGapDays: parseAbsenceGapDays(record.absenceGapDays) ?? DEFAULT_LEAVE_RULES.absenceGapDays,
    absenceGapBasis: isAbsenceGapBasis(record.absenceGapBasis) ? record.absenceGapBasis : DEFAULT_LEAVE_RULES.absenceGapBasis,
    secondCheck: record.secondCheck === true,
    officersSeeSickDocuments: record.officersSeeSickDocuments !== false,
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

/**
 * FIRST_MONTHS rule: the first day after the personal-leave months of this
 * contract (personal leave dated before it comes off vacation). Null for
 * the other modes.
 */
export function personalFirstMonthsEnd(rules: LeaveRulesSettings, contractStart: Date): Date | null {
  if (rules.personalFromVacation !== "FIRST_MONTHS") return null;
  return leaveUsableFrom(contractStart, rules.personalFirstMonths);
}

function monthsText(months: number): string {
  return `${months} month${months === 1 ? "" : "s"}`;
}

/**
 * Null when personal leave may be taken on these dates; otherwise why not.
 * Only the FIRST_MONTHS rule with "can no longer be taken" refuses.
 */
export function personalAfterFirstMonthsMessage(input: {
  rules: LeaveRulesSettings;
  contractStart: Date;
  leaveEnd: Date;
}): string | null {
  if (input.rules.personalAfterFirstMonths !== "NOT_ALLOWED") return null;
  const ends = personalFirstMonthsEnd(input.rules, input.contractStart);
  if (!ends) return null;
  if (startOfUtcDay(input.leaveEnd).getTime() < ends.getTime()) return null;
  const lastDay = new Date(ends.getTime() - 86_400_000);
  return (
    `Personal leave can only be taken in the first ${monthsText(input.rules.personalFirstMonths)} of a contract, ` +
    `up to ${isoDay(lastDay)}. After that, apply for vacation leave.`
  );
}

/** One line for the request form and the Leave you can take card. */
export function describePersonalLeaveRule(rules: LeaveRulesSettings): string {
  switch (rules.personalFromVacation) {
    case "FIRST_MONTHS":
      return (
        `Personal leave is for the first ${monthsText(rules.personalFirstMonths)} of a contract and comes off vacation leave.` +
        (rules.personalAfterFirstMonths === "SEPARATE"
          ? " After that it is its own balance."
          : " After that, vacation leave is used instead.")
      );
    case "ALWAYS":
      return "Personal leave also comes off vacation leave.";
    case "NEVER":
      return "Personal leave is separate from vacation leave.";
    default:
      return "Personal leave comes off vacation leave when set on the contract year.";
  }
}

/** One contract year's allowance inside a balance (for the each-year wait). */
export type YearGrant = { start: Date; grant: number };

export type ContractYearGrantRow = {
  periodStart: Date | string;
  vacationDays?: string | number | null;
  additionalVacationDays?: string | number | null;
  personalDays?: string | number | null;
  sickDays?: string | number | null;
};

function toNumber(value: string | number | null | undefined): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toDate(value: Date | string): Date {
  return typeof value === "string" ? new Date(`${value.slice(0, 10)}T00:00:00.000Z`) : value;
}

/**
 * The contract years whose allowance sits in this balance. Uses the
 * contract's year table when it sets this leave type's days; otherwise the
 * balance is one year starting at its cycle start.
 */
export function yearGrantsForBalance(input: {
  category: string | null | undefined;
  cycleStart: Date;
  cycleEnd: Date;
  entitlement: number;
  contractYears: ContractYearGrantRow[];
}): YearGrant[] {
  const start = startOfUtcDay(input.cycleStart).getTime();
  const end = startOfUtcDay(input.cycleEnd).getTime();
  const grants: YearGrant[] = [];
  for (const year of input.contractYears) {
    const yearStart = startOfUtcDay(toDate(year.periodStart));
    if (yearStart.getTime() < start || yearStart.getTime() > end) continue;
    let grant: number | null = null;
    if (input.category === "VACATION") {
      const base = toNumber(year.vacationDays);
      grant = base == null ? null : base + (toNumber(year.additionalVacationDays) ?? 0);
    } else if (input.category === "PERSONAL") {
      grant = toNumber(year.personalDays);
    } else if (input.category === "SICK") {
      grant = toNumber(year.sickDays);
    }
    if (grant != null) grants.push({ start: yearStart, grant });
  }
  if (grants.length > 0) return grants;
  return [{ start: startOfUtcDay(input.cycleStart), grant: Math.max(0, input.entitlement) }];
}

/**
 * Each-year wait: the days of this balance that cannot be taken yet on
 * `on`: each year's allowance opens `waitBeforeUseMonths` after that year
 * starts. Days carried over from earlier years are never locked.
 */
export function lockedYearAllowance(input: {
  waitBeforeUseMonths: number | null | undefined;
  years: YearGrant[];
  on: Date;
}): { lockedDays: number; opensOn: Date | null } {
  const day = startOfUtcDay(input.on).getTime();
  let lockedDays = 0;
  let opensOn: Date | null = null;
  for (const year of input.years) {
    const opens = leaveUsableFrom(year.start, input.waitBeforeUseMonths);
    if (!opens || opens.getTime() <= day) continue;
    lockedDays += Math.max(0, year.grant);
    if (!opensOn || opens.getTime() < opensOn.getTime()) opensOn = opens;
  }
  return { lockedDays: Number(lockedDays.toFixed(2)), opensOn };
}

/** Null when the request fits what can be taken now; otherwise why not. */
export function eachYearWaitMessage(input: {
  leaveTypeName: string;
  requested: number;
  available: number;
  lockedDays: number;
  opensOn: Date | null;
  waitBeforeUseMonths: number;
}): string | null {
  if (input.lockedDays <= 0) return null;
  const usable = Math.max(0, Number((input.available - input.lockedDays).toFixed(2)));
  if (input.requested <= usable) return null;
  const opens = input.opensOn ? ` from ${isoDay(input.opensOn)}` : " later";
  return (
    `${input.leaveTypeName} for this contract year (${dayCount(input.lockedDays)}) can be taken after ` +
    `${monthsText(input.waitBeforeUseMonths)} of the year,${opens}. ` +
    (usable > 0
      ? `Until then you can take up to ${dayCount(usable)} carried over from earlier years. `
      : "") +
    "HR can record an override with the reason and authority if it must be taken earlier."
  );
}

/** Approved carry-over: kept days not yet moved to the next contract. */
export function keptDaysStillToMove(input: { kept: number; moved: number }): number {
  return Math.max(0, Number((input.kept - input.moved).toFixed(2)));
}

/**
 * The "now open" day that falls in [from, to], if any: the contract start
 * plus the wait, or with the each-year wait, each contract year's start
 * plus the wait (year 2 at 12 + months, and so on).
 */
export function leaveOpeningInWindow(input: {
  contractStart: Date;
  waitBeforeUseMonths: number;
  eachYear: boolean;
  from: Date;
  to: Date;
}): { yearIndex: number; opensOn: Date } | null {
  const from = startOfUtcDay(input.from).getTime();
  const to = startOfUtcDay(input.to).getTime();
  const lastYear = input.eachYear ? 10 : 1;
  for (let yearIndex = 1; yearIndex <= lastYear; yearIndex += 1) {
    const months = 12 * (yearIndex - 1) + input.waitBeforeUseMonths;
    if (months > 120) break;
    const opensOn = leaveUsableFrom(input.contractStart, months);
    if (!opensOn) break;
    if (opensOn.getTime() > to) break;
    if (opensOn.getTime() >= from) return { yearIndex, opensOn };
  }
  return null;
}

export type NoticeCheck =
  | { status: "ENOUGH" }
  /** Short notice accepted with the reason given. */
  | { status: "SHORT_ACCEPTED"; daysGiven: number; requiredDays: number; reason: string }
  /** Short notice allowed, but the reason is missing or too short. */
  | { status: "NEEDS_REASON"; daysGiven: number; requiredDays: number; message: string }
  | { status: "REFUSED"; daysGiven: number; requiredDays: number; message: string };

function dayCount(value: number): string {
  return `${value} day${value === 1 ? "" : "s"}`;
}

/**
 * Notice for a request starting on `startDate`, asked on `today`.
 * `reason` undefined = the caller has no reason box (date changes, imports):
 * short notice is refused as before.
 */
export function checkLeaveNotice(input: {
  requiredDays: number;
  startDate: Date;
  today: Date;
  rules: Pick<LeaveRulesSettings, "shortNotice" | "shortNoticeMinimumDays">;
  reason?: string | null;
}): NoticeCheck {
  const requiredDays = Math.max(0, Math.trunc(input.requiredDays));
  if (requiredDays === 0) return { status: "ENOUGH" };
  const daysGiven = Math.round(
    (startOfUtcDay(input.startDate).getTime() - startOfUtcDay(input.today).getTime()) / 86_400_000,
  );
  if (daysGiven >= requiredDays) return { status: "ENOUGH" };
  const asked = `This leave type asks for ${dayCount(requiredDays)} notice; this request gives ${dayCount(Math.max(0, daysGiven))}.`;
  const floor = input.rules.shortNoticeMinimumDays;
  if (input.rules.shortNotice !== "WITH_REASON" || input.reason === undefined) {
    return { status: "REFUSED", daysGiven, requiredDays, message: `This leave type requires at least ${dayCount(requiredDays)} notice.` };
  }
  if (daysGiven < floor) {
    return {
      status: "REFUSED",
      daysGiven,
      requiredDays,
      message: `${asked} Short-notice requests need at least ${dayCount(floor)} notice. Speak to HR.`,
    };
  }
  const reason = (input.reason ?? "").trim();
  if (reason.length < SHORT_NOTICE_REASON_MIN_LENGTH) {
    return {
      status: "NEEDS_REASON",
      daysGiven,
      requiredDays,
      message: `${asked} Say why it is needed at short notice, so HR can process it.`,
    };
  }
  return { status: "SHORT_ACCEPTED", daysGiven, requiredDays, reason: reason.slice(0, SHORT_NOTICE_REASON_MAX_LENGTH) };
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
 * carried-over days (see unusedCarriedDays), so only the rest is at risk.
 */
export function evaluateCarriedOverExpiryAlert(input: {
  carriedForward: string | number;
  availableBalance: string | number;
  /** Days taken or booked before the carry-over window closes. */
  used: number;
  expiresOn: Date | null;
  asOf: Date;
  noticeDays: number;
}): CarriedOverExpiryAlert | null {
  if (!input.expiresOn) return null;
  const carried = Number(input.carriedForward);
  const available = Number(input.availableBalance);
  if (!Number.isFinite(carried) || !Number.isFinite(available)) return null;
  const atRisk = unusedCarriedDays({ carriedForward: carried, used: input.used, available });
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

/** Who authorised an exception, and for leave starting when. Null days = no limit. */
export function readExceptionTerms(
  read: (key: string) => string,
  person: { userId: string | null },
): { errors: Record<string, string>; authorisedByUserId: string; from: Date | null; to: Date | null } {
  const errors: Record<string, string> = {};
  const day = (key: string): Date | null => {
    const value = read(key);
    if (!value) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) errors[key] = "Enter a date.";
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const authorisedByUserId = read("authorisedByUserId");
  if (!authorisedByUserId) errors.authorisedByUserId = "Choose the officer who authorised it.";
  else if (authorisedByUserId === person.userId) errors.authorisedByUserId = "Nobody can authorise their own exception. Choose someone else.";
  const from = day("effectiveFrom");
  const to = day("effectiveTo");
  if (from && to && to < from) errors.effectiveTo = "The last day can't be before the first.";
  return { errors, authorisedByUserId, from, to };
}

export type LeaveYouCanTakeInput = {
  leaveTypeId: string;
  leaveTypeName: string;
  category: string;
  available: number;
  /** ISO day the waiting period ends; null: no wait (or waived). */
  usableFrom: string | null;
  /** Each-year wait: this year's days not open yet, and when they open. */
  lockedDays?: number;
  lockedOpensOn?: string | null;
};

export type LeaveYouCanTakeItem = {
  leaveTypeId: string;
  leaveTypeName: string;
  category: string;
  /** Days that can be applied for now (personal: the lower of personal and vacation when it comes out of vacation). */
  canApplyFor: number;
  /** Waiting period still running: the ISO day applications open. */
  opensOn: string | null;
  daysUntilOpen: number | null;
  /** Personal leave limited by the vacation balance. */
  limitedByVacation: boolean;
  /** Each-year wait: more days that open later in the year (this year's allowance). */
  moreLater: { days: number; on: string } | null;
  /** FIRST_MONTHS rule: last ISO day personal leave can be taken (still open). */
  availableUntil: string | null;
  /** FIRST_MONTHS rule, "can no longer be taken": the last ISO day it could be taken. */
  closedOn: string | null;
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
  /**
   * FIRST_MONTHS rule: personal leave's window (ISO first day after it) and
   * what happens after.
   */
  personalWindow?: { endsOn: string; afterwards: PersonalAfterFirstMonths } | null;
}): LeaveYouCanTakeItem[] {
  const today = startOfUtcDay(input.asOf).getTime();
  const vacation = input.rows.find((row) => row.category === "VACATION");
  const windowEnd = input.personalWindow ? Date.parse(`${input.personalWindow.endsOn}T00:00:00.000Z`) : null;
  const inWindow = windowEnd != null && today < windowEnd;
  const closed = windowEnd != null && !inWindow && input.personalWindow?.afterwards === "NOT_ALLOWED";
  return input.rows.map((row) => {
    const isPersonal = row.category === "PERSONAL";
    const opensAt = row.usableFrom ? Date.parse(`${row.usableFrom}T00:00:00.000Z`) : null;
    const waiting = opensAt != null && opensAt > today;
    // Personal leave does not wait for vacation's waiting period: it can be
    // taken from the start of the contract, still using vacation days.
    let canApplyFor = Math.max(0, row.available);
    // Each-year wait: this year's allowance not open yet.
    const locked = Math.min(canApplyFor, Math.max(0, row.lockedDays ?? 0));
    const lockedOpens = locked > 0 && row.lockedOpensOn ? Date.parse(`${row.lockedOpensOn}T00:00:00.000Z`) : null;
    canApplyFor = Number((canApplyFor - locked).toFixed(2));
    const allLocked = locked > 0 && canApplyFor <= 0;
    const opens = waiting ? opensAt! : allLocked ? lockedOpens : null;
    const moreLater =
      locked > 0 && !allLocked && row.lockedOpensOn ? { days: Number(locked.toFixed(2)), on: row.lockedOpensOn } : null;
    let limitedByVacation = false;
    if (isPersonal && input.personalTakesFromVacation && vacation) {
      const vacationLeft = Math.max(0, vacation.available);
      if (vacationLeft < canApplyFor) {
        canApplyFor = vacationLeft;
        limitedByVacation = true;
      }
    }
    const personalClosed = isPersonal && closed;
    return {
      leaveTypeId: row.leaveTypeId,
      leaveTypeName: row.leaveTypeName,
      category: row.category,
      canApplyFor: opens != null || personalClosed ? 0 : Number(canApplyFor.toFixed(2)),
      opensOn: opens != null && !personalClosed ? new Date(opens).toISOString().slice(0, 10) : null,
      daysUntilOpen: opens != null && !personalClosed ? Math.round((opens - today) / 86_400_000) : null,
      limitedByVacation: limitedByVacation && !personalClosed,
      moreLater: personalClosed ? null : moreLater,
      availableUntil:
        isPersonal && inWindow && input.personalWindow?.afterwards === "NOT_ALLOWED"
          ? new Date(windowEnd! - 86_400_000).toISOString().slice(0, 10)
          : null,
      closedOn: personalClosed ? new Date(windowEnd! - 86_400_000).toISOString().slice(0, 10) : null,
    };
  });
}

export const LEAVE_NOW_OPEN_NOTIFICATION_TITLE = "Leave can now be applied for";
