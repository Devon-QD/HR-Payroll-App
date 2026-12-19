"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import type {
  OtherEmolumentIncomeStatusCode,
  PersonalAllowanceSourceCode,
  PreviousEmploymentStatusCode,
  TaxCalculationMethodCode,
} from "@/src/modules/payroll/lib/resolve-employee-tax-paye-inputs";
import { taxYearFromAsOfKey, toStatutoryAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";

export type EmployeeTaxProfileFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

const TAX_METHODS: TaxCalculationMethodCode[] = [
  "STANDARD_CUMULATIVE",
  "STANDARD_NON_CUMULATIVE",
  "PREVIOUS_INCOME_INCLUDED",
  "MANUAL_INSTRUCTION",
  "SPECIAL_IRD_INSTRUCTION",
];

const ALLOWANCE_SOURCES: PersonalAllowanceSourceCode[] = [
  "STATUTORY_DEFAULT",
  "TD1",
  "IRD_INSTRUCTION",
  "MANUAL_AUTHORIZED",
];

const PREVIOUS_EMPLOYMENT_STATUSES: PreviousEmploymentStatusCode[] = [
  "NO_PREVIOUS_EMPLOYMENT",
  "PREVIOUS_EMPLOYMENT",
  "UNKNOWN_PREVIOUS_INCOME",
];

const OTHER_EMOLUMENT_STATUSES: OtherEmolumentIncomeStatusCode[] = [
  "NO_OTHER_EMOLUMENTS",
  "HAS_OTHER_EMOLUMENTS",
  "UNKNOWN_OTHER_EMOLUMENTS",
];

const TD1_MODES = ["STANDARD_TD1", "CUSTOM_TD1", "STATUTORY_DEFAULT"] as const;
const TD1_STATUSES = [
  "NOT_SUBMITTED",
  "INCOMPLETE",
  "SUBMITTED",
  "APPROVED",
  "EXPIRED",
  "SUPERSEDED",
] as const;

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseNonNegative(
  value: string,
  field: string,
  fieldErrors: Record<string, string>,
): number | null {
  if (!value) {
    return null;
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    fieldErrors[field] = "Enter a valid amount.";
    return null;
  }
  return amount;
}

export async function saveEmployeeTaxProfile(
  _previousState: EmployeeTaxProfileFormState,
  formData: FormData,
): Promise<EmployeeTaxProfileFormState> {
  const actor = await requireActor(
    "payroll.tax_profile.manage",
    "payroll.setup",
    "payroll.manage",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const employeeId = textValue(formData, "employeeId");
  if (!employeeId) {
    return { status: "error", message: "Something went wrong opening this employee's record. Refresh the page and try again." };
  }

  const fieldErrors: Record<string, string> = {};
  const currentYear = taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));
  const taxYearRaw = textValue(formData, "taxYear");
  const taxYear = taxYearRaw ? Number(taxYearRaw) : currentYear;

  if (!Number.isInteger(taxYear) || taxYear < 2000 || taxYear > 2100) {
    fieldErrors.taxYear = "Enter a valid tax year.";
  }

  const methodRaw = textValue(formData, "taxCalculationMethod");
  const taxCalculationMethod = TAX_METHODS.includes(
    methodRaw as TaxCalculationMethodCode,
  )
    ? (methodRaw as TaxCalculationMethodCode)
    : null;

  if (!taxCalculationMethod) {
    fieldErrors.taxCalculationMethod = "Select a tax calculation method.";
  }

  const sourceRaw = textValue(formData, "personalAllowanceSource");
  const personalAllowanceSource = ALLOWANCE_SOURCES.includes(
    sourceRaw as PersonalAllowanceSourceCode,
  )
    ? (sourceRaw as PersonalAllowanceSourceCode)
    : "STATUTORY_DEFAULT";

  const previousStatusRaw = textValue(formData, "previousEmploymentStatus");
  const previousEmploymentStatus = PREVIOUS_EMPLOYMENT_STATUSES.includes(
    previousStatusRaw as PreviousEmploymentStatusCode,
  )
    ? (previousStatusRaw as PreviousEmploymentStatusCode)
    : null;

  if (!previousEmploymentStatus) {
    fieldErrors.previousEmploymentStatus =
      "Select previous employment status for this tax year.";
  }

  const otherEmolumentRaw = textValue(formData, "otherEmolumentIncomeStatus");
  const otherEmolumentIncomeStatus = OTHER_EMOLUMENT_STATUSES.includes(
    otherEmolumentRaw as OtherEmolumentIncomeStatusCode,
  )
    ? (otherEmolumentRaw as OtherEmolumentIncomeStatusCode)
    : "UNKNOWN_OTHER_EMOLUMENTS";

  const personalAllowance = parseNonNegative(
    textValue(formData, "personalAllowance"),
    "personalAllowance",
    fieldErrors,
  );
  const td1OtherApprovedAnnual = parseNonNegative(
    textValue(formData, "td1OtherApprovedAnnual"),
    "td1OtherApprovedAnnual",
    fieldErrors,
  );

  const td1EffectiveRaw = textValue(formData, "td1EffectiveDate");
  let td1EffectiveDate: Date | null = null;
  if (td1EffectiveRaw) {
    td1EffectiveDate = parseDate(td1EffectiveRaw);
    if (!td1EffectiveDate) {
      fieldErrors.td1EffectiveDate = "Use YYYY-MM-DD.";
    }
  }

  const modeRaw = textValue(formData, "td1TaxMode");
  const statusRaw = textValue(formData, "td1DeclarationStatus");
  const td1TaxMode = TD1_MODES.includes(modeRaw as (typeof TD1_MODES)[number])
    ? (modeRaw as (typeof TD1_MODES)[number])
    : "STATUTORY_DEFAULT";
  const td1DeclarationStatus = TD1_STATUSES.includes(
    statusRaw as (typeof TD1_STATUSES)[number],
  )
    ? (statusRaw as (typeof TD1_STATUSES)[number])
    : "NOT_SUBMITTED";
  const td1Submitted =
    td1DeclarationStatus === "SUBMITTED" || td1DeclarationStatus === "APPROVED"
      ? true
      : formData.get("td1Submitted") === "on" && modeRaw.length === 0;
  const td1ApprovedByIrd = td1DeclarationStatus === "APPROVED";
  const eligibilityRaw = textValue(formData, "personalAllowanceEligible");
  const personalAllowanceEligible =
    eligibilityRaw === "yes" ? true : eligibilityRaw === "no" ? false : null;
  const td1PersonalAllowanceClaimed =
    formData.get("td1PersonalAllowanceClaimed") === "on";
  const td1NisClaimed = formData.get("td1NisClaimed") === "on";
  const td1UseDeclaredTotal = formData.get("td1UseDeclaredTotal") === "on";
  const amountFields = [
    "td1GroupPensionAnnual",
    "td1DeclaredTotalAnnual",
    "td1AllowableNisAnnual",
    "td1PensionAnnual",
    "td1AnnuityAnnual",
    "td1HomeAcquisitionAnnual",
    "td1TertiaryEducationAnnual",
    "td1AlimonyAnnual",
    "td1OtherQualifyingAnnual",
    "td1OtherSeparateAnnual",
    "td1TaxCreditsAnnual",
  ] as const;
  const amounts: Record<(typeof amountFields)[number], number | null> = {
    td1GroupPensionAnnual: null,
    td1DeclaredTotalAnnual: null,
    td1AllowableNisAnnual: null,
    td1PensionAnnual: null,
    td1AnnuityAnnual: null,
    td1HomeAcquisitionAnnual: null,
    td1TertiaryEducationAnnual: null,
    td1AlimonyAnnual: null,
    td1OtherQualifyingAnnual: null,
    td1OtherSeparateAnnual: null,
    td1TaxCreditsAnnual: null,
  };
  for (const field of amountFields) {
    amounts[field] = parseNonNegative(
      textValue(formData, field),
      field,
      fieldErrors,
    );
  }
  const declarationRaw = textValue(formData, "td1DeclarationDate");
  let td1DeclarationDate: Date | null = null;
  if (declarationRaw) {
    td1DeclarationDate = parseDate(declarationRaw);
    if (!td1DeclarationDate) {
      fieldErrors.td1DeclarationDate = "Use YYYY-MM-DD.";
    }
  }
  const reviewRaw = textValue(formData, "td1ReviewDueDate");
  let td1ReviewDueDate: Date | null = null;
  if (reviewRaw) {
    td1ReviewDueDate = parseDate(reviewRaw);
    if (!td1ReviewDueDate) {
      fieldErrors.td1ReviewDueDate = "Use YYYY-MM-DD.";
    }
  }
  const td1ChangeReason = textValue(formData, "td1ChangeReason");
  if (!td1ChangeReason) {
    fieldErrors.td1ChangeReason = "Enter a reason for this tax change.";
  }
  if (
    td1TaxMode === "CUSTOM_TD1" &&
    td1UseDeclaredTotal &&
    amounts.td1DeclaredTotalAnnual == null
  ) {
    fieldErrors.td1DeclaredTotalAnnual =
      "Enter the declared annual total, or turn off “use declared total”.";
  }
  if (
    (td1DeclarationStatus === "SUBMITTED" ||
      td1DeclarationStatus === "APPROVED") &&
    td1TaxMode === "STATUTORY_DEFAULT"
  ) {
    fieldErrors.td1TaxMode =
      "The status says a TD1 was submitted, but the method is No TD1. Choose Standard or Custom TD1.";
  }
  const cumulativeCalculationEnabled =
    formData.get("cumulativeCalculationEnabled") === "on" ||
    taxCalculationMethod === "STANDARD_CUMULATIVE";
  const previousEmploymentDeclared =
    previousEmploymentStatus === "PREVIOUS_EMPLOYMENT";
  const previousEmploymentVerified =
    formData.get("previousEmploymentVerified") === "on";
  const birDirectionPresent = formData.get("birDirectionPresent") === "on";
  const birDirectionReference = nullableText(formData, "birDirectionReference");
  const td1ApprovalReference = nullableText(formData, "td1ApprovalReference");
  const previousEmploymentSource = nullableText(
    formData,
    "previousEmploymentSource",
  );
  const notes = nullableText(formData, "notes");

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      firstName: true,
      lastName: true,
      employeeNumber: true,
    },
  });

  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  const effectiveFrom = new Date(Date.UTC(taxYear, 0, 1));
  const legacyOther = td1OtherApprovedAnnual ?? amounts.td1OtherQualifyingAnnual;
  const td1Decimal =
    legacyOther == null ? null : new Prisma.Decimal(legacyOther.toFixed(2));
  const money = (value: number | null) =>
    value == null ? null : new Prisma.Decimal(value.toFixed(2));
  const td1Columns = {
    td1TaxMode,
    td1DeclarationStatus,
    td1DeclarationDate,
    personalAllowanceEligible,
    td1PersonalAllowanceClaimed,
    td1NisClaimed,
    td1GroupPensionAnnual: money(amounts.td1GroupPensionAnnual),
    td1UseDeclaredTotal,
    td1DeclaredTotalAnnual: money(amounts.td1DeclaredTotalAnnual),
    td1AllowableNisAnnual: money(amounts.td1AllowableNisAnnual),
    td1PensionAnnual: money(amounts.td1PensionAnnual),
    td1AnnuityAnnual: money(amounts.td1AnnuityAnnual),
    td1HomeAcquisitionAnnual: money(amounts.td1HomeAcquisitionAnnual),
    td1TertiaryEducationAnnual: money(amounts.td1TertiaryEducationAnnual),
    td1AlimonyAnnual: money(amounts.td1AlimonyAnnual),
    td1OtherQualifyingAnnual: money(amounts.td1OtherQualifyingAnnual),
    td1OtherSeparateAnnual: money(amounts.td1OtherSeparateAnnual),
    td1TaxCreditsAnnual: money(amounts.td1TaxCreditsAnnual),
    td1ReviewDueDate,
  };
  const allowanceDecimal =
    personalAllowance == null
      ? null
      : new Prisma.Decimal(personalAllowance.toFixed(2));

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      const previous = await transaction.employeeTaxProfile.findUnique({
        where: {
          employeeId_taxYear: {
            employeeId: employee.id,
            taxYear,
          },
        },
      });
      const profile = await transaction.employeeTaxProfile.upsert({
        where: {
          employeeId_taxYear: {
            employeeId: employee.id,
            taxYear,
          },
        },
        create: {
          organizationId: employee.organizationId,
          employeeId: employee.id,
          taxYear,
          taxCalculationMethod: taxCalculationMethod!,
          taxProfileStatus: "ACTIVE",
          personalAllowance: allowanceDecimal,
          personalAllowanceSource,
          td1Submitted,
          td1EffectiveDate,
          td1ApprovedByIrd,
          td1ApprovalReference,
          td1OtherApprovedAnnual: td1Decimal,
          ...td1Columns,
          cumulativeCalculationEnabled,
          previousEmploymentStatus: previousEmploymentStatus!,
          previousEmploymentDeclared,
          previousEmploymentVerified,
          previousEmploymentSource,
          otherEmolumentIncomeStatus,
          birDirectionPresent,
          birDirectionReference,
          effectiveFrom,
          notes,
          createdByUserId: actor.actor.userId,
          updatedByUserId: actor.actor.userId,
        },
        update: {
          taxCalculationMethod: taxCalculationMethod!,
          personalAllowance: allowanceDecimal,
          personalAllowanceSource,
          td1Submitted,
          td1EffectiveDate,
          td1ApprovedByIrd,
          td1ApprovalReference,
          td1OtherApprovedAnnual: td1Decimal,
          ...td1Columns,
          cumulativeCalculationEnabled,
          previousEmploymentStatus: previousEmploymentStatus!,
          previousEmploymentDeclared,
          previousEmploymentVerified,
          previousEmploymentSource,
          otherEmolumentIncomeStatus,
          birDirectionPresent,
          birDirectionReference,
          notes,
          updatedByUserId: actor.actor.userId,
        },
        select: { id: true },
      });

      const revisionCount = await transaction.employeeTd1Revision.count({
        where: { taxProfileId: profile.id },
      });
      await transaction.employeeTd1Revision.create({
        data: {
          organizationId: employee.organizationId,
          employeeId: employee.id,
          taxProfileId: profile.id,
          taxYear,
          version: revisionCount + 1,
          taxMode: td1TaxMode,
          declarationStatus: td1DeclarationStatus,
          effectiveFrom: td1EffectiveDate ?? effectiveFrom,
          declarationDate: td1DeclarationDate,
          birApprovalReference: td1ApprovalReference,
          annualDeductionsSnapshot: td1UseDeclaredTotal
            ? money(amounts.td1DeclaredTotalAnnual)
            : null,
          taxCreditsSnapshot: money(amounts.td1TaxCreditsAnnual),
          configuration: {
            ...amounts,
            personalAllowance,
            personalAllowanceEligible,
            td1PersonalAllowanceClaimed,
            td1NisClaimed,
            td1UseDeclaredTotal,
            td1TaxMode,
            td1DeclarationStatus,
          },
          reason: td1ChangeReason,
          storedFileId: previous?.td1StoredFileId ?? null,
          createdByUserId: actor.actor.userId,
        },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId: employee.organizationId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeTaxProfile",
        entityId: profile.id,
        description: `Updated ${taxYear} tax profile for ${employee.firstName} ${employee.lastName} (${employee.employeeNumber}).`,
        oldValues: previous
          ? {
              td1TaxMode: previous.td1TaxMode,
              td1DeclarationStatus: previous.td1DeclarationStatus,
              personalAllowance: previous.personalAllowance?.toString() ?? null,
              td1OtherApprovedAnnual:
                previous.td1OtherApprovedAnnual?.toString() ?? null,
              td1DeclaredTotalAnnual:
                previous.td1DeclaredTotalAnnual?.toString() ?? null,
            }
          : undefined,
        newValues: {
          taxYear,
          taxCalculationMethod,
          personalAllowance,
          personalAllowanceSource,
          td1Submitted,
          td1ApprovedByIrd,
          td1OtherApprovedAnnual: legacyOther,
          td1TaxMode,
          td1DeclarationStatus,
          td1ChangeReason,
          effectiveDate: (td1EffectiveDate ?? effectiveFrom)
            .toISOString()
            .slice(0, 10),
          cumulativeCalculationEnabled,
          previousEmploymentStatus,
          previousEmploymentDeclared,
          previousEmploymentVerified,
          otherEmolumentIncomeStatus,
          birDirectionPresent,
          ...amounts,
        },
        ...metadata,
      });
    });
  } catch (error) {
    console.error("Unable to save employee tax profile:", error);
    return {
      status: "error",
      message: "The tax details couldn't be saved. Please try again.",
    };
  }

  revalidatePath(`/payroll/employees/${employee.id}`);
  revalidatePath(`/people/employees/${employee.id}`);
  revalidatePath("/payroll");

  return {
    status: "success",
    message: `Tax profile for ${taxYear} saved.`,
  };
}
