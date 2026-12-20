/**
 * NIS sickness benefit claims on a sick leave case (extended sick leave,
 * step 6). Pure and client-safe.
 *
 * The estimate is guidance only: NIBTT decides the amount. Only the confirmed
 * amount, typed in from NIBTT's decision, reduces pay (through the leave's
 * NIS benefit offset).
 */

export const NIS_CLAIM_STATUSES = ["NOT_STARTED", "SUBMITTED", "QUERIED", "APPROVED", "REFUSED", "PAID"] as const;
export type NisClaimStatus = (typeof NIS_CLAIM_STATUSES)[number];

export const NIS_CLAIM_STATUS_LABEL: Record<NisClaimStatus, string> = {
  NOT_STARTED: "Not started",
  SUBMITTED: "Submitted",
  QUERIED: "Queried",
  APPROVED: "Approved",
  REFUSED: "Refused",
  PAID: "Paid",
};

/** Statuses with NIBTT's decision: a confirmed amount belongs only to these. */
export const DECIDED_CLAIM_STATUSES: readonly NisClaimStatus[] = ["APPROVED", "PAID"];

function utc(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
}

/** Calendar days from `from` to `to`, both counted. */
export function claimDays(from: string, to: string): number {
  return Math.max(0, Math.round((utc(to) - utc(from)) / 86_400_000) + 1);
}

/** The last day to claim: `claimDays` days from the first sick day, counting it. */
export function claimDeadline(firstSickDay: string, days: number): string {
  return new Date(utc(firstSickDay) + (Math.max(1, days) - 1) * 86_400_000).toISOString().slice(0, 10);
}

export type NisClaimEstimate = { amount: number; basis: string };

/**
 * A rough benefit: monthly insurable pay (salary, at most the top NIS band's
 * floor) × 12 ÷ 52 for a week, × benefit %, a seventh of that a day, for the
 * claim's calendar days after the waiting days. Waiting days come off only
 * the case's first claim. Null when the salary is not known.
 */
export function estimateNisClaim(input: {
  monthlySalary: number | null;
  /** Monthly floor of the highest NIS earnings class, the most insurable pay counts to. */
  insurableCap: number | null;
  from: string;
  to: string;
  waitingDays: number;
  benefitPercent: number;
  firstClaim: boolean;
}): NisClaimEstimate | null {
  if (input.monthlySalary == null || !(input.monthlySalary > 0)) return null;
  const insurable = input.insurableCap != null && input.insurableCap > 0 ? Math.min(input.monthlySalary, input.insurableCap) : input.monthlySalary;
  const weekly = (insurable * 12) / 52;
  const waiting = input.firstClaim ? Math.max(0, input.waitingDays) : 0;
  const days = Math.max(0, claimDays(input.from, input.to) - waiting);
  const amount = Math.round(((weekly * input.benefitPercent) / 100 / 7) * days * 100) / 100;
  const money = (value: number) => value.toLocaleString("en-TT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const basis = `${days} day${days === 1 ? "" : "s"}${waiting > 0 ? ` after ${waiting} waiting` : ""} at ${input.benefitPercent}% of ${money(weekly)} a week`;
  return { amount, basis };
}

export type ClaimInput = {
  status: string;
  coversFrom: string;
  coversTo: string;
  reference: string | null;
  submittedOn: string | null;
  decidedOn: string | null;
  confirmedAmount: number | null;
  /** The case's first and last sick days, which a claim must stay within. */
  caseFrom: string;
  caseTo: string;
};

export type CheckedClaim = {
  status: NisClaimStatus;
  coversFrom: string;
  coversTo: string;
  reference: string | null;
  submittedOn: string | null;
  decidedOn: string | null;
  confirmedAmount: number | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Checks a claim from the form; a confirmed amount only with NIBTT's decision. */
export function checkNisClaim(input: ClaimInput): { ok: true; claim: CheckedClaim } | { ok: false; message: string } {
  const status = NIS_CLAIM_STATUSES.find((value) => value === input.status);
  if (!status) return { ok: false, message: "Choose the claim's status." };
  if (!DAY.test(input.coversFrom) || !DAY.test(input.coversTo)) return { ok: false, message: "Enter the days the claim covers." };
  if (input.coversTo < input.coversFrom) return { ok: false, message: "The claim can't end before it starts." };
  if (input.coversFrom < input.caseFrom || input.coversTo > input.caseTo) return { ok: false, message: "The claim must cover days of this case only." };
  const submittedOn = input.submittedOn && DAY.test(input.submittedOn) ? input.submittedOn : null;
  const decidedOn = input.decidedOn && DAY.test(input.decidedOn) ? input.decidedOn : null;
  if (status !== "NOT_STARTED" && !submittedOn) return { ok: false, message: "Enter the day it was sent to NIS." };
  if (submittedOn && decidedOn && decidedOn < submittedOn) return { ok: false, message: "NIS can't decide before the claim was sent." };
  const decided = DECIDED_CLAIM_STATUSES.includes(status) || status === "REFUSED";
  if (decided && !decidedOn) return { ok: false, message: "Enter the day of NIS's decision." };
  let confirmedAmount: number | null = null;
  if (input.confirmedAmount != null) {
    if (!DECIDED_CLAIM_STATUSES.includes(status)) return { ok: false, message: "Only an approved or paid claim has a confirmed amount." };
    if (!Number.isFinite(input.confirmedAmount) || input.confirmedAmount <= 0 || input.confirmedAmount > 1_000_000) {
      return { ok: false, message: "The confirmed amount must be more than 0 and at most 1,000,000." };
    }
    confirmedAmount = Math.round(input.confirmedAmount * 100) / 100;
  }
  const reference = input.reference?.trim().slice(0, 80) || null;
  return { ok: true, claim: { status, coversFrom: input.coversFrom, coversTo: input.coversTo, reference, submittedOn, decidedOn, confirmedAmount } };
}

/** Claims may not cover the same day twice. */
export function overlapsAnother(claim: { coversFrom: string; coversTo: string }, others: readonly { coversFrom: string; coversTo: string }[]): boolean {
  return others.some((other) => claim.coversFrom <= other.coversTo && other.coversFrom <= claim.coversTo);
}

/**
 * Whether a claim's confirmed amount comes off pay: only through the leave's
 * NIS benefit offset, which exists only when the leave type takes the benefit
 * off pay. NONE: nothing comes off; WAITING: the next regular payslip takes it
 * off; TAKEN: a posted payslip did.
 */
export function nisClaimPay(confirmed: boolean, offset: { paidPayRunId: string | null } | undefined): "NONE" | "WAITING" | "TAKEN" {
  if (!confirmed || !offset) return "NONE";
  return offset.paidPayRunId ? "TAKEN" : "WAITING";
}
