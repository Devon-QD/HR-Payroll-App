import { prisma } from "@/lib/prisma";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";
import type {
  EmployeeTaxProfileStatusCode,
  OtherEmolumentIncomeStatusCode,
  PersonalAllowanceSourceCode,
  PreviousEmploymentStatusCode,
  TaxCalculationMethodCode,
} from "@/src/modules/payroll/lib/resolve-employee-tax-paye-inputs";
import type {
  Td1DeclarationStatus,
  Td1TaxMode,
} from "@/src/modules/payroll/lib/td1-resolution";

export type EmployeeTaxProfileRecord = {
  id: string;
  employeeId: string;
  organizationId: string;
  taxYear: number;
  taxCalculationMethod: TaxCalculationMethodCode;
  taxProfileStatus: EmployeeTaxProfileStatusCode;
  personalAllowance: string | null;
  personalAllowanceSource: PersonalAllowanceSourceCode;
  td1Submitted: boolean;
  td1EffectiveDate: string | null;
  td1ApprovedByIrd: boolean;
  td1ApprovalReference: string | null;
  td1OtherApprovedAnnual: string | null;
  td1StoredFileId: string | null;
  td1TaxMode: Td1TaxMode;
  td1DeclarationStatus: Td1DeclarationStatus;
  personalAllowanceEligible: boolean | null;
  td1PersonalAllowanceClaimed: boolean;
  td1NisClaimed: boolean;
  td1GroupPensionAnnual: string | null;
  td1UseDeclaredTotal: boolean;
  td1DeclaredTotalAnnual: string | null;
  td1AllowableNisAnnual: string | null;
  td1PensionAnnual: string | null;
  td1AnnuityAnnual: string | null;
  td1HomeAcquisitionAnnual: string | null;
  td1TertiaryEducationAnnual: string | null;
  td1AlimonyAnnual: string | null;
  td1OtherQualifyingAnnual: string | null;
  td1OtherSeparateAnnual: string | null;
  td1TaxCreditsAnnual: string | null;
  cumulativeCalculationEnabled: boolean;
  previousEmploymentStatus: PreviousEmploymentStatusCode;
  previousEmploymentDeclared: boolean;
  previousEmploymentVerified: boolean;
  previousEmploymentSource: string | null;
  otherEmolumentIncomeStatus: OtherEmolumentIncomeStatusCode;
  birDirectionPresent: boolean;
  birDirectionReference: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  updatedAt: string;
};

function mapTaxProfile(row: {
  id: string;
  employeeId: string;
  organizationId: string;
  taxYear: number;
  taxCalculationMethod: string;
  taxProfileStatus: string;
  personalAllowance: { toString(): string } | null;
  personalAllowanceSource: string;
  td1Submitted: boolean;
  td1EffectiveDate: Date | null;
  td1ApprovedByIrd: boolean;
  td1ApprovalReference: string | null;
  td1OtherApprovedAnnual: { toString(): string } | null;
  td1StoredFileId: string | null;
  td1TaxMode: Td1TaxMode;
  td1DeclarationStatus: Td1DeclarationStatus;
  personalAllowanceEligible: boolean | null;
  td1PersonalAllowanceClaimed: boolean;
  td1NisClaimed: boolean;
  td1GroupPensionAnnual: { toString(): string } | null;
  td1UseDeclaredTotal: boolean;
  td1DeclaredTotalAnnual: { toString(): string } | null;
  td1AllowableNisAnnual: { toString(): string } | null;
  td1PensionAnnual: { toString(): string } | null;
  td1AnnuityAnnual: { toString(): string } | null;
  td1HomeAcquisitionAnnual: { toString(): string } | null;
  td1TertiaryEducationAnnual: { toString(): string } | null;
  td1AlimonyAnnual: { toString(): string } | null;
  td1OtherQualifyingAnnual: { toString(): string } | null;
  td1OtherSeparateAnnual: { toString(): string } | null;
  td1TaxCreditsAnnual: { toString(): string } | null;
  cumulativeCalculationEnabled: boolean;
  previousEmploymentStatus: string;
  previousEmploymentDeclared: boolean;
  previousEmploymentVerified: boolean;
  previousEmploymentSource: string | null;
  otherEmolumentIncomeStatus: string;
  birDirectionPresent: boolean;
  birDirectionReference: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  notes: string | null;
  updatedAt: Date;
}): EmployeeTaxProfileRecord {
  return {
    id: row.id,
    employeeId: row.employeeId,
    organizationId: row.organizationId,
    taxYear: row.taxYear,
    taxCalculationMethod:
      row.taxCalculationMethod as TaxCalculationMethodCode,
    taxProfileStatus: row.taxProfileStatus as EmployeeTaxProfileStatusCode,
    personalAllowance: row.personalAllowance?.toString() ?? null,
    personalAllowanceSource:
      row.personalAllowanceSource as PersonalAllowanceSourceCode,
    td1Submitted: row.td1Submitted,
    td1EffectiveDate: row.td1EffectiveDate
      ? row.td1EffectiveDate.toISOString().slice(0, 10)
      : null,
    td1ApprovedByIrd: row.td1ApprovedByIrd,
    td1ApprovalReference: row.td1ApprovalReference,
    td1OtherApprovedAnnual: row.td1OtherApprovedAnnual?.toString() ?? null,
    td1StoredFileId: row.td1StoredFileId,
    td1TaxMode: row.td1TaxMode,
    td1DeclarationStatus: row.td1DeclarationStatus,
    personalAllowanceEligible: row.personalAllowanceEligible,
    td1PersonalAllowanceClaimed: row.td1PersonalAllowanceClaimed,
    td1NisClaimed: row.td1NisClaimed,
    td1GroupPensionAnnual: row.td1GroupPensionAnnual?.toString() ?? null,
    td1UseDeclaredTotal: row.td1UseDeclaredTotal,
    td1DeclaredTotalAnnual: row.td1DeclaredTotalAnnual?.toString() ?? null,
    td1AllowableNisAnnual: row.td1AllowableNisAnnual?.toString() ?? null,
    td1PensionAnnual: row.td1PensionAnnual?.toString() ?? null,
    td1AnnuityAnnual: row.td1AnnuityAnnual?.toString() ?? null,
    td1HomeAcquisitionAnnual: row.td1HomeAcquisitionAnnual?.toString() ?? null,
    td1TertiaryEducationAnnual:
      row.td1TertiaryEducationAnnual?.toString() ?? null,
    td1AlimonyAnnual: row.td1AlimonyAnnual?.toString() ?? null,
    td1OtherQualifyingAnnual: row.td1OtherQualifyingAnnual?.toString() ?? null,
    td1OtherSeparateAnnual: row.td1OtherSeparateAnnual?.toString() ?? null,
    td1TaxCreditsAnnual: row.td1TaxCreditsAnnual?.toString() ?? null,
    cumulativeCalculationEnabled: row.cumulativeCalculationEnabled,
    previousEmploymentStatus:
      row.previousEmploymentStatus as PreviousEmploymentStatusCode,
    previousEmploymentDeclared: row.previousEmploymentDeclared,
    previousEmploymentVerified: row.previousEmploymentVerified,
    previousEmploymentSource: row.previousEmploymentSource,
    otherEmolumentIncomeStatus:
      row.otherEmolumentIncomeStatus as OtherEmolumentIncomeStatusCode,
    birDirectionPresent: row.birDirectionPresent,
    birDirectionReference: row.birDirectionReference,
    effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10),
    effectiveTo: row.effectiveTo
      ? row.effectiveTo.toISOString().slice(0, 10)
      : null,
    notes: row.notes,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getEmployeeTaxProfile(
  employeeId: string,
  taxYear?: number,
): Promise<EmployeeTaxProfileRecord | null> {
  const year =
    taxYear ?? taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));

  const row = await prisma.employeeTaxProfile.findUnique({
    where: {
      employeeId_taxYear: {
        employeeId,
        taxYear: year,
      },
    },
  });

  return row ? mapTaxProfile(row) : null;
}

export async function getEmployeeTaxProfileForAsOf(
  employeeId: string,
  asOf: Date | string,
): Promise<EmployeeTaxProfileRecord | null> {
  const asOfKey = toStatutoryAsOfKey(asOf);
  return getEmployeeTaxProfile(employeeId, taxYearFromAsOfKey(asOfKey));
}
