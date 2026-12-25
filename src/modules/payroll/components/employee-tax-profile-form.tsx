"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageShell } from "@/src/components/layout/page-shell";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { Term } from "@/src/components/ui/term";
import {
  saveEmployeeTaxProfile,
  type EmployeeTaxProfileFormState,
} from "@/src/modules/payroll/actions/save-employee-tax-profile";
import type { EmployeePayrollSetup } from "@/src/modules/payroll/lib/payroll-setup-types";
import { td1MonthlyEquivalent } from "@/src/modules/payroll/lib/td1-resolution";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { todayIsoDate } from "@/src/lib/today";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const initialState: EmployeeTaxProfileFormState = {
  status: "idle",
  message: "",
};

const METHOD_OPTIONS = [
  {
    value: "STANDARD_NON_CUMULATIVE",
    label: "Standard (non-cumulative)",
  },
  {
    value: "STANDARD_CUMULATIVE",
    label: "Standard (cumulative) — Phase 4",
  },
  {
    value: "PREVIOUS_INCOME_INCLUDED",
    label: "Previous income included — Phase 3",
  },
  {
    value: "MANUAL_INSTRUCTION",
    label: "Manual instruction",
  },
  {
    value: "SPECIAL_IRD_INSTRUCTION",
    label: "Special IRD instruction",
  },
] as const;

const ALLOWANCE_SOURCE_OPTIONS = [
  { value: "STATUTORY_DEFAULT", label: "Statutory default" },
  { value: "TD1", label: "TD1" },
  { value: "IRD_INSTRUCTION", label: "IRD instruction" },
  { value: "MANUAL_AUTHORIZED", label: "Manual (authorized)" },
] as const;

const PREVIOUS_EMPLOYMENT_OPTIONS = [
  {
    value: "NO_PREVIOUS_EMPLOYMENT",
    label: "No previous employment this tax year",
  },
  {
    value: "PREVIOUS_EMPLOYMENT",
    label: "Yes — previous employment (enter prior YTD on setup)",
  },
  {
    value: "UNKNOWN_PREVIOUS_INCOME",
    label: "Unknown — requires review (do not assume zero)",
  },
] as const;

const OTHER_EMOLUMENT_OPTIONS = [
  { value: "NO_OTHER_EMOLUMENTS", label: "No" },
  { value: "HAS_OTHER_EMOLUMENTS", label: "Yes" },
  { value: "UNKNOWN_OTHER_EMOLUMENTS", label: "Unknown" },
] as const;

type EmployeeTaxProfileFormProps = {
  setup: EmployeePayrollSetup;
  /** This year and next year. */
  yearChoices: [current: number, next: number];
};

export function EmployeeTaxProfileForm({
  setup,
  yearChoices,
}: EmployeeTaxProfileFormProps) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    saveEmployeeTaxProfile,
    initialState,
  );
  const tax = setup.taxProfile;
  const isUpcomingYear = tax.taxYear > yearChoices[0];

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <PageShell
      id="tax"
      size="lg"
      className="min-w-0 scroll-mt-28 pt-0 sm:pt-0 md:pt-0 lg:pt-0"
    >      <form onSubmit={formAction} className="min-w-0 space-y-6">
        <UnsavedFormGuard state={state} />
        <input type="hidden" name="employeeId" value={setup.employee.id} />
        <input type="hidden" name="taxYear" value={tax.taxYear} />

        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <SectionHeading>
              Tax profile · {tax.taxYear}
            </SectionHeading>
            <p className="text-sm text-muted-foreground">
              Per-tax-year <Term code="PAYE">PAYE</Term> / <Term code="TD1">TD1</Term> treatment for {tax.taxYear}.
              {isUpcomingYear
                ? ` Saving here does not change ${yearChoices[0]}.`
                : null}
            </p>
            <nav
              aria-label="Tax profile year"
              className="inline-flex gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
            >
              {yearChoices.map((year) => (
                <Link
                  key={year}
                  // Relative: the form is also the People record's Payroll tab.
                  href={`?year=${year}#tax`}
                  aria-current={year === tax.taxYear ? "true" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm tabular-nums transition-colors",
                    year === tax.taxYear
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                  )}
                >
                  {year}
                </Link>
              ))}
            </nav>
          </div>
          <Button type="submit" disabled={pending} size="sm">
            <Save className="size-4" />
            {pending ? "Saving…" : "Save tax profile"}
          </Button>
        </div>

        {state.status === "error" && state.message ? (
          <p className="text-sm text-destructive">{state.message}</p>
        ) : null}

        <Td1Summary setup={setup} isUpcomingYear={isUpcomingYear} />

        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <label className="text-sm font-medium" htmlFor="td1TaxMode">
              TD1 method
            </label>
            <select
              id="td1TaxMode"
              name="td1TaxMode"
              defaultValue={tax.td1Source.td1TaxMode ?? "STATUTORY_DEFAULT"}
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              <option value="STANDARD_TD1">Standard TD1 (calculated)</option>
              <option value="CUSTOM_TD1">Custom TD1 (entered)</option>
              <option value="STATUTORY_DEFAULT">No TD1 (no personal allowance)</option>
            </select>
            {state.fieldErrors?.td1TaxMode ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.td1TaxMode}
              </p>
            ) : null}
          </div>
          <div className="min-w-0 space-y-2">
            <label className="text-sm font-medium" htmlFor="td1DeclarationStatus">
              TD1 status
            </label>
            <select
              id="td1DeclarationStatus"
              name="td1DeclarationStatus"
              defaultValue={tax.td1Source.td1DeclarationStatus ?? "NOT_SUBMITTED"}
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              <option value="NOT_SUBMITTED">Not submitted</option>
              <option value="INCOMPLETE">Incomplete</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="APPROVED">BIR approved</option>
              <option value="EXPIRED">Expired</option>
              <option value="SUPERSEDED">Superseded</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="td1DeclarationDate">
              Declaration date
            </label>
            <Input
              id="td1DeclarationDate"
              name="td1DeclarationDate"
              type="date"
              defaultValue={tax.td1DeclarationDate ?? ""}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="td1ReviewDueDate">
              Review due
            </label>
            <Input
              id="td1ReviewDueDate"
              name="td1ReviewDueDate"
              type="date"
              defaultValue={tax.td1ReviewDueDate ?? ""}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="personalAllowanceEligible">
              Personal allowance eligibility
            </label>
            <select
              id="personalAllowanceEligible"
              name="personalAllowanceEligible"
              defaultValue={
                tax.td1Source.personalAllowanceEligible === true
                  ? "yes"
                  : tax.td1Source.personalAllowanceEligible === false
                    ? "no"
                    : ""
              }
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              <option value="">Not recorded</option>
              <option value="yes">Eligible (resident or pension)</option>
              <option value="no">Not eligible</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="td1ChangeReason">
              Reason for this change
            </label>
            <Input
              id="td1ChangeReason"
              name="td1ChangeReason"
              required
              placeholder="e.g. Declaration received, BIR approval, correction"
            />
            {state.fieldErrors?.td1ChangeReason ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.td1ChangeReason}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="td1PersonalAllowanceClaimed"
              defaultChecked={tax.td1Source.td1PersonalAllowanceClaimed === true}
            />
            Personal allowance claimed
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="td1NisClaimed"
              defaultChecked={tax.td1Source.td1NisClaimed === true}
            />
            Allowable NIS claimed
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="td1UseDeclaredTotal"
              defaultChecked={tax.td1Source.td1UseDeclaredTotal === true}
            />
            Custom total already includes standard deductions
          </label>
        </div>

        <details className="rounded-md border border-border/70 px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">
            Advanced TD1 amounts
          </summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <AmountField
              id="td1DeclaredTotalAnnual"
              label="Declared annual total"
              defaultValue={tax.td1Source.td1DeclaredTotalAnnual}
              error={state.fieldErrors?.td1DeclaredTotalAnnual}
            />
            <AmountField
              id="td1GroupPensionAnnual"
              label="Company group pension"
              defaultValue={tax.td1Source.td1GroupPensionAnnual}
            />
            <AmountField
              id="td1PensionAnnual"
              label="Approved pension"
              defaultValue={tax.td1Source.td1PensionAnnual}
            />
            <AmountField
              id="td1AnnuityAnnual"
              label="Approved deferred annuity"
              defaultValue={tax.td1Source.td1AnnuityAnnual}
            />
            <AmountField
              id="td1AllowableNisAnnual"
              label="Allowable NIS (leave blank to calculate)"
              defaultValue={tax.td1Source.td1AllowableNisAnnual}
            />
            <AmountField
              id="td1HomeAcquisitionAnnual"
              label="First-time home acquisition"
              defaultValue={tax.td1Source.td1HomeAcquisitionAnnual}
            />
            <AmountField
              id="td1TertiaryEducationAnnual"
              label="Tertiary education"
              defaultValue={tax.td1Source.td1TertiaryEducationAnnual}
            />
            <AmountField
              id="td1AlimonyAnnual"
              label="Alimony or maintenance"
              defaultValue={tax.td1Source.td1AlimonyAnnual}
            />
            <AmountField
              id="td1OtherQualifyingAnnual"
              label="Other qualifying contributions"
              defaultValue={tax.td1Source.td1OtherQualifyingAnnual}
            />
            <AmountField
              id="td1OtherSeparateAnnual"
              label="Other separate deductions"
              defaultValue={tax.td1Source.td1OtherSeparateAnnual}
            />
            <AmountField
              id="td1TaxCreditsAnnual"
              label="Tax credits (reduce tax, not income)"
              defaultValue={tax.td1Source.td1TaxCreditsAnnual}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Annuity, home acquisition, tertiary education, alimony, other
            separate deductions, and tax credits apply only when status is BIR
            approved. A declared total is not added to the standard allowance.
          </p>
        </details>

        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <label className="text-sm font-medium" htmlFor="taxCalculationMethod">
              Tax calculation method
            </label>
            <select
              id="taxCalculationMethod"
              name="taxCalculationMethod"
              defaultValue={tax.taxCalculationMethod}
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              {METHOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {state.fieldErrors?.taxCalculationMethod ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.taxCalculationMethod}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="personalAllowanceSource"
            >
              Personal allowance source
            </label>
            <select
              id="personalAllowanceSource"
              name="personalAllowanceSource"
              defaultValue={tax.personalAllowanceSource}
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              {ALLOWANCE_SOURCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0 space-y-2">
            <label className="text-sm font-medium" htmlFor="personalAllowance">
              Personal allowance override (annual TTD)
            </label>
            <Input
              id="personalAllowance"
              name="personalAllowance"
              type="number"
              min={0}
              step={0.01}
              defaultValue={tax.personalAllowance ?? ""}
              placeholder="Leave blank for org statutory default"
            />
            {state.fieldErrors?.personalAllowance ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.personalAllowance}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                When set, replaces the organization PAYE personal allowance for
                this employee and tax year.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="taxProfileTd1OtherApprovedAnnual"
            >
              TD1 other approved deductions (annual TTD)
            </label>
            <Input
              id="taxProfileTd1OtherApprovedAnnual"
              name="td1OtherApprovedAnnual"
              type="number"
              min={0}
              step={0.01}
              defaultValue={tax.td1OtherApprovedAnnual ?? ""}
              placeholder="e.g. Pension, annuity, tax-savings, etc."
            />
            {state.fieldErrors?.td1OtherApprovedAnnual ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.td1OtherApprovedAnnual}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Combined with 70% of employee NIS under the PAYE approved-
                deduction cap. Source: {tax.source.replaceAll("_", " ")}.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="td1EffectiveDate">
              TD1 effective date
            </label>
            <Input
              id="td1EffectiveDate"
              name="td1EffectiveDate"
              type="date"
              defaultValue={tax.td1EffectiveDate ?? ""}
            />
            {state.fieldErrors?.td1EffectiveDate ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.td1EffectiveDate}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="td1ApprovalReference"
            >
              TD1 / IRD approval reference
            </label>
            <Input
              id="td1ApprovalReference"
              name="td1ApprovalReference"
              defaultValue={tax.td1ApprovalReference ?? ""}
              placeholder="Optional reference"
            />
          </div>
        </div>

        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="previousEmploymentStatus"
            >
              Previous employment this tax year
            </label>
            <select
              id="previousEmploymentStatus"
              name="previousEmploymentStatus"
              defaultValue={tax.previousEmploymentStatus}
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              {PREVIOUS_EMPLOYMENT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {state.fieldErrors?.previousEmploymentStatus ? (
              <p className="text-xs text-destructive">
                {state.fieldErrors.previousEmploymentStatus}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Unknown means prior income is not assumed zero — review before
                posting.
              </p>
            )}
          </div>

          <div className="min-w-0 space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="otherEmolumentIncomeStatus"
            >
              Other emoluments (same tax year)
            </label>
            <select
              id="otherEmolumentIncomeStatus"
              name="otherEmolumentIncomeStatus"
              defaultValue={tax.otherEmolumentIncomeStatus}
              className="border-input bg-background flex h-9 w-full min-w-0 rounded-md border px-3 text-sm"
            >
              {OTHER_EMOLUMENT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="flex min-w-0 items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="td1Submitted"
              className="mt-0.5 shrink-0"
              defaultChecked={tax.td1Submitted}
            />
            <span className="min-w-0 text-pretty">TD1 submitted</span>
          </label>
          <label className="flex min-w-0 items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="td1ApprovedByIrd"
              className="mt-0.5 shrink-0"
              defaultChecked={tax.td1ApprovedByIrd}
            />
            <span className="min-w-0 text-pretty">TD1 approved by IRD</span>
          </label>
          <label className="flex min-w-0 items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="cumulativeCalculationEnabled"
              className="mt-0.5 shrink-0"
              defaultChecked={tax.cumulativeCalculationEnabled}
            />
            <span className="min-w-0 text-pretty">
              Cumulative calculation enabled
            </span>
          </label>
          <label className="flex min-w-0 items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="previousEmploymentVerified"
              className="mt-0.5 shrink-0"
              defaultChecked={tax.previousEmploymentVerified}
            />
            <span className="min-w-0 text-pretty">
              Previous employment verified
            </span>
          </label>
          <label className="flex min-w-0 items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="birDirectionPresent"
              className="mt-0.5 shrink-0"
              defaultChecked={tax.birDirectionPresent}
            />
            <span className="min-w-0 text-pretty">BIR direction present</span>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="birDirectionReference"
            >
              BIR direction reference
            </label>
            <Input
              id="birDirectionReference"
              name="birDirectionReference"
              defaultValue={tax.birDirectionReference ?? ""}
              placeholder="Optional BIR direction / instruction ref"
            />
          </div>
          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="previousEmploymentSource"
            >
              Previous employment source
            </label>
            <Input
              id="previousEmploymentSource"
              name="previousEmploymentSource"
              defaultValue={tax.previousEmploymentSource ?? ""}
              placeholder="e.g. TD4 / prior employer letter"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <label className="text-sm font-medium" htmlFor="taxProfileNotes">
              Notes
            </label>
            <Textarea
              id="taxProfileNotes"
              name="notes"
              rows={3}
              defaultValue={tax.notes ?? ""}
              placeholder="Tax treatment notes for this year"
            />
          </div>
        </div>
      </form>
    </PageShell>
  );
}

function AmountField({
  id,
  label,
  defaultValue,
  error,
}: {
  id: string;
  label: string;
  defaultValue: number | null | undefined;
  error?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <Input
        id={id}
        name={id}
        type="number"
        min={0}
        step={0.01}
        defaultValue={defaultValue ?? ""}
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function moneyText(amount: number): string {
  return amount.toLocaleString("en-TT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function Td1Summary({
  setup,
  isUpcomingYear,
}: {
  setup: EmployeePayrollSetup;
  isUpcomingYear: boolean;
}) {
  const td1 = setup.statutoryPreview?.paye?.td1;
  const nisClass = setup.statutoryPreview?.nis?.classCode ?? null;
  const review = setup.taxProfile.td1ReviewDueDate;
  const status = setup.taxProfile.td1Source.td1DeclarationStatus ?? "NOT_SUBMITTED";
  const needsReview =
    status === "NOT_SUBMITTED" ||
    status === "INCOMPLETE" ||
    status === "EXPIRED" ||
    (review != null && review <= todayIsoDate());

  return (
    <div className="space-y-2 border-y border-border/70 py-3 text-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Annual summary · income year {setup.taxProfile.taxYear}
        {nisClass ? ` · NIS class ${nisClass}` : ""}
      </p>
      {needsReview ? (
        <p className="text-xs text-warning-ink">
          This declaration needs review before relief is relied on.
        </p>
      ) : null}
      {td1 ? (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <SummaryItem label="Personal allowance" amount={td1.personalAllowance} />
          <SummaryItem
            label="Projected annual employee NIS"
            amount={td1.projectedEmployeeNisAnnual}
          />
          <SummaryItem label="Allowable NIS deduction" amount={td1.allowableNis} />
          <SummaryItem
            label="Other eligible deductions"
            amount={td1.otherEligibleDeductions}
          />
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Annual TD1</dt>
            <dd className="text-lg font-semibold tabular-nums">
              TTD {moneyText(td1.annualDeductionsApplied)}
            </dd>
          </div>
          <SummaryItem
            label="Monthly equivalent (not deducted)"
            amount={td1MonthlyEquivalent(td1.annualDeductionsApplied)}
          />
          <SummaryItem label="Annual tax credits" amount={td1.taxCreditsApplied} />
        </dl>
      ) : (
        <p className="text-xs text-muted-foreground">
          {isUpcomingYear
            ? `The annual TD1 preview is available once ${setup.taxProfile.taxYear} starts.`
            : "The annual TD1 is calculated when earnings and a PAYE schedule are available. It is not deducted from net pay."}
        </p>
      )}
      {td1?.warnings.map((warning) => (
        <p key={warning} className="text-xs text-muted-foreground">
          {warning}
        </p>
      ))}
    </div>
  );
}

function SummaryItem({ label, amount }: { label: string; amount: number }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">TTD {moneyText(amount)}</dd>
    </div>
  );
}
