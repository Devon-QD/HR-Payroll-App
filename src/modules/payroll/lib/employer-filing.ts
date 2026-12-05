/**
 * The employer's own identifiers for statutory returns (BIR, PAYE account,
 * NIS registration), plus the trade name, address and contact printed on the
 * NIS forms. Stored as an organisation setting. Client-safe (no Prisma).
 */
import { isValidBirNumber, isValidPayeNumber, normaliseBirNumber, normalisePayeNumber } from "@/src/modules/payroll/lib/td4";

export const EMPLOYER_FILING_SETTING_CODE = "payroll.employer_filing";

export type EmployerFilingDetails = {
  tradeName: string;
  address: string;
  telephone: string;
  birNumber: string;
  payeNumber: string;
  nisRegistrationNumber: string;
  preparedBy: string;
};

export const EMPTY_EMPLOYER_FILING: EmployerFilingDetails = {
  tradeName: "",
  address: "",
  telephone: "",
  birNumber: "",
  payeNumber: "",
  nisRegistrationNumber: "",
  preparedBy: "",
};

function text(value: unknown, max = 300): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function parseEmployerFiling(value: unknown): EmployerFilingDetails {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...EMPTY_EMPLOYER_FILING };
  const v = value as Record<string, unknown>;
  return {
    tradeName: text(v.tradeName, 160),
    address: text(v.address, 400),
    telephone: text(v.telephone, 40),
    birNumber: text(v.birNumber, 20),
    payeNumber: text(v.payeNumber, 20),
    nisRegistrationNumber: text(v.nisRegistrationNumber, 30),
    preparedBy: text(v.preparedBy, 120),
  };
}

export type EmployerFilingFieldErrors = Partial<Record<keyof EmployerFilingDetails, string>>;

/** Normalise what was typed; blank numbers are allowed (filled in later). */
export function validateEmployerFiling(input: EmployerFilingDetails): { details: EmployerFilingDetails; fieldErrors: EmployerFilingFieldErrors } {
  const fieldErrors: EmployerFilingFieldErrors = {};
  const birNumber = input.birNumber ? normaliseBirNumber(input.birNumber) : "";
  if (birNumber && !isValidBirNumber(birNumber)) fieldErrors.birNumber = "Enter the ten-digit BIR number (leading zeros are added for you).";
  const payeNumber = input.payeNumber ? normalisePayeNumber(input.payeNumber) : "";
  if (payeNumber && !isValidPayeNumber(payeNumber)) fieldErrors.payeNumber = "Enter the PAYE account number as PYE- followed by 8 characters, e.g. PYE-12345678.";
  const nisRegistrationNumber = input.nisRegistrationNumber.replace(/\s+/g, "");
  if (nisRegistrationNumber && !/^[A-Za-z0-9-]{3,20}$/.test(nisRegistrationNumber)) fieldErrors.nisRegistrationNumber = "Use letters, digits and dashes only.";
  return { details: { ...input, birNumber, payeNumber, nisRegistrationNumber }, fieldErrors };
}

export function employerFilingComplete(details: EmployerFilingDetails) {
  return {
    td4: isValidBirNumber(details.birNumber) && isValidPayeNumber(details.payeNumber),
    nis: Boolean(details.nisRegistrationNumber && details.tradeName && details.address),
  };
}
