/**
 * Probation decisions: confirm the appointment, extend the probation, or do
 * not continue. Pure rules, shared by the form and the service (client-safe).
 * Dates are ISO days (YYYY-MM-DD).
 */
import { calculateProbationEndFromMonths } from "@/src/modules/hr/lib/contract-probation";

export const PROBATION_OUTCOMES = ["CONFIRM", "EXTEND", "END"] as const;
export type ProbationOutcome = (typeof PROBATION_OUTCOMES)[number];

export const PROBATION_OUTCOME_LABELS: Record<ProbationOutcome, string> = {
  CONFIRM: "Confirm appointment",
  EXTEND: "Extend probation",
  END: "Do not continue",
};

export const PROBATION_AUTHORITY_TYPES = ["NOTE", "BOARD", "LETTER", "OTHER"] as const;
export type ProbationAuthorityType = (typeof PROBATION_AUTHORITY_TYPES)[number];

export const PROBATION_AUTHORITY_LABELS: Record<ProbationAuthorityType, string> = {
  NOTE: "Note",
  BOARD: "Board decision",
  LETTER: "Letter",
  OTHER: "Other",
};

/**
 * Probations that ended before this day stay off Home and the reminders: they
 * ended more than 30 days before decisions could be recorded. They can still
 * be decided from the contract.
 */
export const PROBATION_DECISIONS_FROM = "2026-11-12";

export function isProbationOutcome(value: string): value is ProbationOutcome {
  return (PROBATION_OUTCOMES as readonly string[]).includes(value);
}

export function isProbationAuthorityType(value: string): value is ProbationAuthorityType {
  return (PROBATION_AUTHORITY_TYPES as readonly string[]).includes(value);
}

export function parseIsoDay(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

/** New end dates offered on the form, counted from the current probation end. */
export function extensionPresets(
  probationEndDate: string,
  contractEndDate: string | null,
): { months: number; date: string }[] {
  return [1, 3, 6].flatMap((months) => {
    const date = calculateProbationEndFromMonths(probationEndDate, months);
    return date && (!contractEndDate || date <= contractEndDate) ? [{ months, date }] : [];
  });
}

export type ProbationAuthorityInput = {
  authorityType: string;
  authorityNumber: string;
  authorityDate: string;
  registryRecordId: string;
};

export type ProbationDecisionInput = ProbationAuthorityInput & {
  outcome: string;
  newProbationEndDate: string;
  lastWorkingDay: string;
  reason: string;
};

export type ProbationContractFacts = {
  startDate: string;
  endDate: string | null;
  probationEndDate: string | null;
};

export function validateProbationAuthority(
  input: ProbationAuthorityInput,
  today: string,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const given = Boolean(input.authorityNumber || input.authorityDate || input.registryRecordId);
  if (input.authorityType && !isProbationAuthorityType(input.authorityType)) {
    errors.authorityType = "Choose a type from the list.";
  } else if (given && !input.authorityType) {
    errors.authorityType = "Choose what kind of authority this is.";
  }
  if (input.authorityType && !input.authorityNumber && !input.registryRecordId) {
    errors.authorityNumber = "Enter the number, or leave the authority blank and add it later.";
  }
  if (input.authorityNumber.length > 120) {
    errors.authorityNumber = "Use 120 characters or fewer.";
  }
  if (input.authorityDate) {
    if (!parseIsoDay(input.authorityDate)) errors.authorityDate = "Enter a valid date.";
    else if (input.authorityDate > today) errors.authorityDate = "The authority cannot be dated in the future.";
  }
  return errors;
}

/** Field errors for a new decision; empty when it can be recorded. */
export function validateProbationDecision(
  input: ProbationDecisionInput,
  contract: ProbationContractFacts,
  today: string,
): Record<string, string> {
  const errors = validateProbationAuthority(input, today);
  if (!isProbationOutcome(input.outcome)) {
    errors.outcome = "Choose what was decided.";
    return errors;
  }
  if (input.reason.length > 2000) errors.reason = "Use 2,000 characters or fewer.";

  if (input.outcome === "EXTEND") {
    const date = parseIsoDay(input.newProbationEndDate);
    if (!date) errors.newProbationEndDate = "Enter the new probation end date.";
    else if (contract.probationEndDate && date <= contract.probationEndDate)
      errors.newProbationEndDate = "The new date must be after the current probation end.";
    else if (date < today) errors.newProbationEndDate = "The new date cannot be in the past.";
    else if (contract.endDate && date > contract.endDate)
      errors.newProbationEndDate = "Probation cannot run past the contract end date.";
    if (!input.reason) errors.reason = "Give the reason for the extension.";
  }

  if (input.outcome === "END") {
    const date = parseIsoDay(input.lastWorkingDay);
    if (!date) errors.lastWorkingDay = "Enter the last working day.";
    else if (date < contract.startDate)
      errors.lastWorkingDay = "The last working day cannot be before the contract start date.";
    else if (contract.endDate && date > contract.endDate)
      errors.lastWorkingDay = "The last working day cannot be after the contract end date.";
    if (!input.reason) errors.reason = "Give the reason for not continuing.";
  }
  return errors;
}

/** The contract closes the day after the last working day. */
export function isEndDue(lastWorkingDay: string, today: string): boolean {
  return lastWorkingDay < today;
}

export function formatAuthority(input: {
  authorityType: string | null;
  authorityNumber: string | null;
}): string | null {
  if (!input.authorityNumber) return null;
  const label =
    input.authorityType && isProbationAuthorityType(input.authorityType) && input.authorityType !== "OTHER"
      ? `${PROBATION_AUTHORITY_LABELS[input.authorityType]} `
      : "";
  return `${label}${input.authorityNumber}`;
}

export function probationDecisionHref(employeeId: string, contractId: string): string {
  return `/people/employees/${employeeId}/contracts/${contractId}/probation`;
}
