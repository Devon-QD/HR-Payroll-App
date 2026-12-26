"use client";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { personInitialsFromDisplayName } from "@/src/lib/person-initials";
import {
  CircleAlert,
  CircleCheck,
  Landmark,
  Plus,
  Save,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { HubSectionNav } from "@/src/components/layout/hub-ui";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { MoneyAmount } from "@/src/components/money-amount";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  deactivatePaymentInstruction,
  verifyPaymentInstruction,
  type PaymentInstructionLifecycleState,
} from "@/src/modules/payroll/actions/manage-payment-instructions";
import {
  savePayrollProfile,
  type PayrollProfileFormState,
} from "@/src/modules/payroll/actions/save-payroll-profile";
import { FinancialInstitutionSelect } from "@/src/modules/payroll/components/financial-institution-select";
import type { EmployeePayrollSetup } from "@/src/modules/payroll/lib/payroll-setup-types";
import {
  ACH_FIELD_HELP,
  isManualAccountPlaceholder,
} from "@/src/modules/payroll/lib/ach-employee-fields";
import {
  OTHER_FINANCIAL_INSTITUTION_ID,
  getTtFinancialInstitutionById,
} from "@/src/modules/payroll/lib/tt-financial-institutions";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";

const initialState: PayrollProfileFormState = {
  status: "idle",
  message: "",
};

const instructionIdle: PaymentInstructionLifecycleState = {
  status: "idle",
  message: "",
};

function InstructionActionForm({
  action,
  children,
  hidden,
}: {
  action: (
    prev: PaymentInstructionLifecycleState,
    formData: FormData,
  ) => Promise<PaymentInstructionLifecycleState>;
  children: React.ReactNode;
  hidden: Record<string, string>;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(action, instructionIdle);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    } else if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction} className="inline-flex">
      {Object.entries(hidden).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  );
}

type PayrollProfileFormProps = {
  /** Employee record tabs (People ↔ Payroll stay one record). */
  entityNav?: ReactNode;
  /**
   * The employee record band is drawn above (record page v2): show a plain
   * "Payroll setup" heading with the actions instead of the identity row.
   */
  compactHeader?: boolean;
  setup: EmployeePayrollSetup;
  /** Optional link to the employee tax-year overview (Phase 8). */
  taxYearHref?: string;
  canVerifyInstructions?: boolean;
  canDeactivateInstructions?: boolean;
};

type BankAccountRow = {
  rowId: string;
  /** Select value: DB institution id, catalog key, or `other`. */
  institutionId: string;
  /** Official institution name (or custom text when Other) — ACH ABA label. */
  bankName: string;
  /** ACH ABA / routing when known. */
  routingNumber: string;
  accountNumber: string;
  /** ACH Individual Name */
  accountName: string;
  /** SAVINGS | CHEQUING — ACH Payment Type */
  accountType: "SAVINGS" | "CHEQUING";
  amount: string;
  percentage: string;
  /** Secondary split mode when percentage allocations are enabled. */
  splitMode: "fixed" | "percentage";
  isPrimary: boolean;
  /** MANUAL = paid outside ACH; no routing / ACH account rules. */
  settlementMethod: "ACH" | "MANUAL";
};

function resolveInstitutionSelection(
  account: EmployeePayrollSetup["bankAccounts"][number],
  institutions: EmployeePayrollSetup["financialInstitutions"],
): { institutionId: string; bankName: string } {
  if (account.financialInstitutionId) {
    const match = institutions.find(
      (row) => row.id === account.financialInstitutionId,
    );
    if (match) {
      return { institutionId: match.id, bankName: match.displayName };
    }
  }

  const trimmed = account.bankName.trim();
  if (!trimmed) {
    return { institutionId: "", bankName: "" };
  }

  const byName = institutions.find(
    (row) =>
      row.displayName.toLowerCase() === trimmed.toLowerCase() ||
      row.shortName.toLowerCase() === trimmed.toLowerCase(),
  );
  if (byName) {
    return { institutionId: byName.id, bankName: byName.displayName };
  }

  return {
    institutionId: OTHER_FINANCIAL_INSTITUTION_ID,
    bankName: trimmed,
  };
}

/** ABA / routing for a selected institution (DB option, else catalog fallback). */
function resolveInstitutionRouting(
  institutionId: string,
  institutions: EmployeePayrollSetup["financialInstitutions"],
): string {
  if (!institutionId || institutionId === OTHER_FINANCIAL_INSTITUTION_ID) {
    return "";
  }

  const match = institutions.find(
    (item) => item.id === institutionId || item.catalogKey === institutionId,
  );
  const fromDb =
    match?.routingCode?.trim() || match?.achParticipantCode?.trim() || "";
  if (fromDb) {
    return fromDb;
  }

  const catalogKey = match?.catalogKey ?? institutionId;
  return getTtFinancialInstitutionById(catalogKey)?.routingCode?.trim() || "";
}

function defaultAccountHolderName(setup: EmployeePayrollSetup): string {
  return setup.employee.displayName.trim();
}

function normalizeRowAccountType(
  value: string | null | undefined,
): "SAVINGS" | "CHEQUING" {
  return value === "CHEQUING" || value === "CURRENT" ? "CHEQUING" : "SAVINGS";
}

function newBankAccount(
  isPrimary: boolean,
  defaultHolderName = "",
): BankAccountRow {
  return {
    rowId: crypto.randomUUID(),
    institutionId: "",
    bankName: "",
    routingNumber: "",
    accountNumber: "",
    accountName: defaultHolderName,
    accountType: "SAVINGS",
    amount: "",
    percentage: "",
    splitMode: "fixed",
    isPrimary,
    settlementMethod: "ACH",
  };
}

export function PayrollProfileForm({
  setup,
  taxYearHref,
  canVerifyInstructions = false,
  canDeactivateInstructions = false,
  entityNav = null,
  compactHeader = false,
}: PayrollProfileFormProps) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    savePayrollProfile,
    initialState,
  );
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  // Saving redirects to the payroll record; refused saves keep the warning.
  const unsavedDialog = useUnsavedFormWarning(formElement);

  const institutions = setup.financialInstitutions ?? [];
  const bankingFlags = setup.bankingFlags ?? {
    bankingEnabled: true,
    splitDepositEnabled: true,
    multipleAccountsEnabled: true,
    percentageAllocationEnabled: false,
    postNetSplitEnabled: false,
  };

  const [paymentMethod, setPaymentMethod] = useState<string>(
    setup.profile?.paymentMethod ?? "BANK_TRANSFER",
  );

  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>(
    setup.bankAccounts.length > 0
      ? setup.bankAccounts.map((account) => {
          const selection = resolveInstitutionSelection(account, institutions);
          const storedRouting = account.routingNumber?.trim() ?? "";
          // Prefer stored ABA; when blank (e.g. ACH sync linked FI only),
          // show institution / catalog routing so the field is visible and
          // persists on the next save.
          const routingNumber =
            storedRouting ||
            resolveInstitutionRouting(selection.institutionId, institutions);
          const hasPercentage =
            account.percentage != null && Number(account.percentage) > 0;
          const settlementMethod =
            account.settlementMethod === "MANUAL" ? "MANUAL" : "ACH";
          return {
            rowId: account.id,
            institutionId: selection.institutionId,
            bankName: selection.bankName,
            routingNumber: settlementMethod === "MANUAL" ? "" : routingNumber,
            accountNumber: isManualAccountPlaceholder(account.accountNumber)
              ? ""
              : account.accountNumber,
            accountName:
              account.accountName?.trim() || defaultAccountHolderName(setup),
            accountType: normalizeRowAccountType(account.accountType),
            amount: account.amount ?? "",
            percentage: account.percentage ?? "",
            splitMode: hasPercentage ? ("percentage" as const) : ("fixed" as const),
            isPrimary: account.isPrimary,
            settlementMethod,
          };
        })
      : [newBankAccount(true, defaultAccountHolderName(setup))],
  );

  const [allowanceTaxable, setAllowanceTaxable] = useState<
    Record<string, boolean>
  >(() => {
    const initial: Record<string, boolean> = {};
    for (const element of setup.payElements) {
      if (
        element.source === "CONTRACT_ALLOWANCE" &&
        element.contractAllowanceId
      ) {
        initial[element.contractAllowanceId] = element.isTaxable;
      }
    }
    return initial;
  });

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  function updateRow(rowId: string, changes: Partial<BankAccountRow>) {
    setBankAccounts((rows) =>
      rows.map((row) => (row.rowId === rowId ? { ...row, ...changes } : row)),
    );
  }

  function setPrimary(rowId: string) {
    setBankAccounts((rows) =>
      rows.map((row) =>
        row.rowId === rowId
          ? { ...row, isPrimary: true, amount: "" }
          : { ...row, isPrimary: false },
      ),
    );
  }

  function removeRow(rowId: string) {
    setBankAccounts((rows) => {
      const remaining = rows.filter((row) => row.rowId !== rowId);
      if (remaining.length > 0 && !remaining.some((row) => row.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true, amount: "" };
      }
      return remaining;
    });
  }

  const showBankSection =
    paymentMethod === "BANK_TRANSFER" && bankingFlags.bankingEnabled;
  const canAddAnotherAccount =
    bankingFlags.multipleAccountsEnabled && bankingFlags.splitDepositEnabled;
  const payrollHref = "/payroll";
  const setupPayslipHref = `/payroll/employees/${setup.employee.id}/payslip`;
  const currency =
    setup.currentContract?.currency ??
    setup.payElements[0]?.currency ??
    "TTD";
  const baseSalaryRaw = setup.currentContract?.baseSalary;
  const baseSalary =
    baseSalaryRaw != null && baseSalaryRaw !== ""
      ? Number(baseSalaryRaw)
      : null;
  const hasBaseSalary =
    baseSalary != null && Number.isFinite(baseSalary) && baseSalary > 0;
  const allocatedTotal = bankAccounts.reduce((sum, row) => {
    if (row.isPrimary) {
      return sum;
    }
    const value = Number(row.amount);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  const primaryRemainder = hasBaseSalary
    ? Math.round((baseSalary - allocatedTotal) * 100) / 100
    : null;
  const exceedsSalary =
    hasBaseSalary && allocatedTotal > baseSalary + Number.EPSILON;
  const primaryCount = bankAccounts.filter((row) => row.isPrimary).length;

  const bankAccountsJson = JSON.stringify(
    showBankSection
      ? bankAccounts.map((row) => ({
          financialInstitutionId: row.institutionId || null,
          bankName: row.bankName.trim(),
          branchName: null,
          accountNumber: row.accountNumber.trim(),
          accountName: row.accountName.trim() || null,
          accountType: row.accountType,
          routingNumber:
            row.settlementMethod === "MANUAL"
              ? null
              : row.routingNumber.trim() || null,
          amount:
            row.isPrimary || row.splitMode === "percentage"
              ? null
              : row.amount.trim() === ""
                ? null
                : Number(row.amount),
          percentage:
            row.isPrimary || row.splitMode === "fixed"
              ? null
              : row.percentage.trim() === ""
                ? null
                : Number(row.percentage),
          isPrimary: row.isPrimary,
          settlementMethod: row.settlementMethod,
        }))
      : [],
  );

  const allowanceTaxableJson = JSON.stringify(allowanceTaxable);
  const hasEditableAllowances = Object.keys(allowanceTaxable).length > 0;

  return (
    <>
    <form ref={setFormElement} onSubmit={formAction}>
      {unsavedDialog}
      <PageShell size="lg" className="min-w-0">
        <PageHeader
          variant={compactHeader ? "plain" : undefined}
          code={compactHeader ? undefined : setup.employee.employeeNumber}
          title={compactHeader ? "Payroll setup" : setup.employee.displayName}
          section={compactHeader ? undefined : "Payroll setup"}
          icon={compactHeader ? Wallet : undefined}
          avatar={
            compactHeader
              ? undefined
              : personInitialsFromDisplayName(setup.employee.displayName)
          }
          description={
            compactHeader
              ? "Pay profile, bank and statutory setup."
              : (setup.currentContract?.positionTitle ??
                "Configure pay profile, bank, and statutory setup.")
          }
          actions={
            <FormPageActions cancelHref={payrollHref}>
              <Button
                type="submit"
                disabled={pending || (showBankSection && exceedsSalary)}
              >
                <Save />
                {pending ? "Saving…" : "Save payroll setup"}
              </Button>
              <OverflowMenu
                label="Payroll setup actions"
                items={[
                  ...(taxYearHref
                    ? [
                        {
                          key: "tax-year",
                          label: "Tax year",
                          href: taxYearHref,
                        },
                      ]
                    : []),
                  {
                    key: "payslip",
                    label: "View payslip",
                    href: setupPayslipHref,
                  },
                ]}
              />
            </FormPageActions>
          }
        />

        {entityNav}

        <HubSectionNav
          items={[
            { href: "#profile", label: "Profile & bank" },
            { href: "#tax", label: "Tax profile" },
            { href: "#opening-ytd", label: "Opening YTD" },
            { href: "#prior-employment", label: "Prior employment" },
            { href: "#recurring", label: "Recurring" },
            { href: "#tax-year", label: "Tax year" },
          ]}
        />
        <input type="hidden" name="employeeId" value={setup.employee.id} />
        {setup.profile?.updatedAt ? (
          <input
            type="hidden"
            name="expectedUpdatedAt"
            value={setup.profile.updatedAt}
          />
        ) : null}
        <input type="hidden" name="bankAccountsJson" value={bankAccountsJson} />
        <input
          type="hidden"
          name="allowanceTaxableJson"
          value={allowanceTaxableJson}
        />

        <div id="profile" className="flex scroll-mt-28 flex-col gap-6">
        {state.status === "error" && (
          <div
            role="alert"
            className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
          >
            {state.message}
          </div>
        )}

        <section className="flex flex-wrap items-center gap-2">
          {setup.readiness.isReady ? (
            <Badge variant="success">
              <CircleCheck />
              Payroll ready
            </Badge>
          ) : (
            <Badge variant="warning">
              <CircleAlert />
              Not payroll ready
            </Badge>
          )}
        </section>

        {!setup.readiness.isReady &&
        setup.readiness.blockingIssues.length > 0 ? (
          <section className="rounded-md border border-warning/30 bg-warning/10 p-4">
            <p className="text-sm font-medium text-warning-ink">
              Blocking issues
            </p>
            <ul className="mt-2 space-y-1 text-sm text-warning-ink">
              {setup.readiness.blockingIssues.map((issue) => (
                <li key={issue}>• {issue}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {(setup.readiness.softWarnings?.length ?? 0) > 0 ? (
          <section className="rounded-md border border-warning/40 bg-warning/10 p-4">
            <p className="text-sm font-medium text-warning-ink">
              Warnings
            </p>
            <p className="mt-1 text-xs text-warning-ink/80">
              These do not block pay-run inclusion.
            </p>
            <ul className="mt-2 space-y-1 text-sm text-warning-ink">
              {setup.readiness.softWarnings?.map((warning) => (
                <li key={warning}>• {warning}</li>
              ))}
            </ul>
          </section>
        ) : null}

        <section>
          <div className="mb-4 flex items-center gap-2">
            <Wallet className="size-4 text-muted-foreground" />
            <SectionHeading>Payroll assignment</SectionHeading>
          </div>

          <div className="grid min-w-0 gap-5 md:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <FieldLabel htmlFor="payFrequency">Pay frequency</FieldLabel>
              <select
                id="payFrequency"
                name="payFrequency"
                defaultValue={
                  setup.profile?.payFrequency === "BIWEEKLY"
                    ? "FORTNIGHTLY"
                    : (setup.profile?.payFrequency ?? "MONTHLY")
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="MONTHLY">Monthly</option>
                <option value="FORTNIGHTLY">Fortnightly / Biweekly</option>
                <option value="WEEKLY">Weekly</option>
                <option value="SEMI_MONTHLY">Semi-monthly</option>
              </select>
              {state.fieldErrors?.payFrequency ? (
                <FieldError className="mt-0">
                  {state.fieldErrors.payFrequency}
                </FieldError>
              ) : null}
            </div>

            <div className="min-w-0 space-y-2">
              <FieldLabel htmlFor="paymentMethod">Payment method</FieldLabel>
              <select
                id="paymentMethod"
                name="paymentMethod"
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="BANK_TRANSFER">Bank transfer</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CASH">Cash</option>
              </select>
              {state.fieldErrors?.paymentMethod ? (
                <FieldError className="mt-0">
                  {state.fieldErrors.paymentMethod}
                </FieldError>
              ) : null}
            </div>

            <div className="min-w-0 space-y-2">
              <FieldLabel htmlFor="nisNumber">NIS number</FieldLabel>
              {setup.employee.nisNumber ? (
                <>
                  <Input
                    id="nisNumber"
                    value={setup.employee.nisNumber}
                    readOnly
                    className="bg-muted"
                  />
                  <input
                    type="hidden"
                    name="nisNumber"
                    value={setup.employee.nisNumber}
                  />
                  <FieldHint className="mt-0">
                    From the employee record — edit on the employee profile.
                  </FieldHint>
                </>
              ) : (
                <>
                  <Input
                    id="nisNumber"
                    name="nisNumber"
                    defaultValue={setup.statutoryNumbers.nisNumber ?? ""}
                    placeholder="National insurance number"
                  />
                  <FieldHint className="mt-0">
                    Not on the employee record yet. Saving writes this to the
                    employee profile when you have people.manage.
                  </FieldHint>
                </>
              )}
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <FieldLabel htmlFor="birNumber">BIR number</FieldLabel>
                {!setup.employee.birNumber &&
                !setup.statutoryNumbers.birNumber &&
                !(setup.profile?.exemptFromPaye ?? false) ? (
                  <Badge variant="warning">Missing — does not block payroll</Badge>
                ) : null}
              </div>
              {setup.employee.birNumber ? (
                <>
                  <Input
                    id="birNumber"
                    value={setup.employee.birNumber}
                    readOnly
                    className="bg-muted"
                  />
                  <input
                    type="hidden"
                    name="birNumber"
                    value={setup.employee.birNumber}
                  />
                  <FieldHint className="mt-0">
                    From the employee record — edit on the employee profile.
                  </FieldHint>
                </>
              ) : (
                <>
                  <Input
                    id="birNumber"
                    name="birNumber"
                    defaultValue={setup.statutoryNumbers.birNumber ?? ""}
                    placeholder="Board of Inland Revenue file number"
                  />
                  <FieldHint className="mt-0">
                    Not on the employee record yet. Saving writes this to the
                    employee profile when you have people.manage.
                  </FieldHint>
                </>
              )}
            </div>

            <label className="flex min-w-0 items-start gap-2 text-sm font-medium md:items-end md:pb-2">
              <input
                type="checkbox"
                name="pensionOnlyIncome"
                className="mt-1 shrink-0 md:mt-0 md:mb-1"
                defaultChecked={setup.profile?.pensionOnlyIncome ?? false}
              />
              <span className="min-w-0 text-pretty">
                Pension is only source of income (Health Surcharge exempt)
              </span>
            </label>

            <div className="min-w-0 space-y-3 md:col-span-2">
              <p className="text-sm font-medium">Statutory exemptions</p>
              <p className="text-pretty text-xs text-muted-foreground">
                Opt this employee out of specific statutory deductions. Exempt
                flags also relax payroll readiness (NIS number / BIR number)
                where applicable.
              </p>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <label className="flex min-w-0 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="receivingNisRetirementBenefit"
                    className="mt-0.5 shrink-0"
                    defaultChecked={
                      setup.profile?.receivingNisRetirementBenefit ?? false
                    }
                  />
                  <span className="min-w-0">
                    <span className="font-medium">
                      Receiving NIS retirement benefit
                    </span>
                    <span className="mt-0.5 block text-pretty text-xs font-normal text-muted-foreground">
                      When aged 60–64, enables Class Z (employer injury only)
                      instead of normal NIS.
                    </span>
                  </span>
                </label>
                <label className="flex min-w-0 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="exemptFromNis"
                    className="mt-0.5 shrink-0"
                    defaultChecked={
                      setup.profile?.exemptFromNis ??
                      setup.newProfileStatutoryDefaults?.exemptFromNis ??
                      false
                    }
                  />
                  <span className="min-w-0">
                    <span className="font-medium">Exempt from NIS</span>
                    <span className="mt-0.5 block text-pretty text-xs font-normal text-muted-foreground">
                      No employee or employer NIS. NIS number not required for
                      readiness.
                    </span>
                  </span>
                </label>
                <label className="flex min-w-0 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="exemptFromHealthSurcharge"
                    className="mt-0.5 shrink-0"
                    defaultChecked={
                      setup.profile?.exemptFromHealthSurcharge ??
                      setup.newProfileStatutoryDefaults
                        ?.exemptFromHealthSurcharge ??
                      false
                    }
                  />
                  <span className="min-w-0">
                    <span className="font-medium">
                      Exempt from Health Surcharge
                    </span>
                    <span className="mt-0.5 block text-pretty text-xs font-normal text-muted-foreground">
                      Health Surcharge calculates as zero for this employee.
                    </span>
                  </span>
                </label>
                <label className="flex min-w-0 items-start gap-2 text-sm sm:col-span-2 xl:col-span-1">
                  <input
                    type="checkbox"
                    name="exemptFromPaye"
                    className="mt-0.5 shrink-0"
                    defaultChecked={
                      setup.profile?.exemptFromPaye ??
                      setup.newProfileStatutoryDefaults?.exemptFromPaye ??
                      false
                    }
                  />
                  <span className="min-w-0">
                    <span className="font-medium">Exempt from PAYE</span>
                    <span className="mt-0.5 block text-pretty text-xs font-normal text-muted-foreground">
                      No PAYE deducted. BIR number not required for readiness.
                    </span>
                  </span>
                </label>
              </div>
              <MinimumWageExemptField
                defaultExempt={setup.profile?.minimumWageExempt ?? false}
                defaultReason={setup.profile?.minimumWageExemptReason ?? ""}
                error={state.fieldErrors?.minimumWageExemptReason ?? null}
              />
              <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="grid gap-1.5">
                  <FieldLabel htmlFor="nisCategoryOverride">
                    NIS category override
                  </FieldLabel>
                  <select
                    id="nisCategoryOverride"
                    name="nisCategoryOverride"
                    defaultValue={setup.profile?.nisCategoryOverride ?? ""}
                    className="h-8 rounded-lg border border-border bg-background px-2.5 text-sm"
                  >
                    <option value="">Automatic (from age)</option>
                    <option value="NORMAL">Normal NIS</option>
                    <option value="CLASS_Z">Class Z</option>
                    <option value="EXEMPT">Exempt / not applicable</option>
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <FieldLabel htmlFor="nisOverrideEffectiveFrom">
                    Override effective from
                  </FieldLabel>
                  <Input
                    id="nisOverrideEffectiveFrom"
                    type="date"
                    name="nisOverrideEffectiveFrom"
                    defaultValue={
                      setup.profile?.nisOverrideEffectiveFrom ?? ""
                    }
                  />
                </div>
                <div className="grid gap-1.5">
                  <FieldLabel htmlFor="nisOverrideEffectiveTo">
                    Override effective to
                  </FieldLabel>
                  <Input
                    id="nisOverrideEffectiveTo"
                    type="date"
                    name="nisOverrideEffectiveTo"
                    defaultValue={setup.profile?.nisOverrideEffectiveTo ?? ""}
                  />
                </div>
                <div className="grid gap-1.5 md:col-span-2 xl:col-span-1">
                  <FieldLabel htmlFor="nisOverrideReason">
                    Override reason
                  </FieldLabel>
                  <Input
                    id="nisOverrideReason"
                    name="nisOverrideReason"
                    defaultValue={setup.profile?.nisOverrideReason ?? ""}
                    placeholder="Optional note for audit"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 md:col-span-2">
              <FieldLabel htmlFor="notes">Notes</FieldLabel>
              <Textarea
                id="notes"
                name="notes"
                rows={3}
                defaultValue={setup.profile?.notes ?? ""}
              />
            </div>
          </div>
        </section>

        {setup.statutoryPreview ? (
          <section className="min-w-0 rounded-md border border-border/70 bg-muted/20 p-4">
            <p className="text-sm font-medium">Estimated statutory deductions</p>
            <p className="mt-1 text-pretty text-xs text-muted-foreground">
              Based on taxable pay{" "}
              <MoneyAmount
                value={setup.statutoryPreview.monthlyTaxableEarnings}
                currency={currency}
                size="sm"
                className="inline text-xs"
              />
              /mo from current contract base salary plus taxable allowances.
              Non-taxable allowances remain in gross pay only.
            </p>

            <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">NIS (employee)</p>
                <div className="mt-1.5 text-pretty text-sm font-medium">
                  {setup.profile?.exemptFromNis ? (
                    "Exempt (opt-out)"
                  ) : setup.statutoryPreview.nis ? (
                    setup.statutoryPreview.nis.belowMinimum ? (
                      "Below Class I — none"
                    ) : (
                      <span className="inline-flex flex-wrap items-baseline gap-1">
                        Class {setup.statutoryPreview.nis.classCode}:
                        <MoneyAmount
                          value={
                            setup.statutoryPreview.nis.employeeMonthly
                          }
                          currency="TTD"
                          size="sm"
                        />
                        /mo ({setup.statutoryPreview.nis.weeksInPeriod} wk)
                      </span>
                    )
                  ) : (
                    "No NIS classes configured"
                  )}
                </div>
              </div>

              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">PAYE</p>
                <div className="mt-1.5 text-pretty text-sm font-medium">
                  {setup.profile?.exemptFromPaye ? (
                    "Exempt (opt-out)"
                  ) : setup.statutoryPreview.paye ? (
                    <span className="inline-flex flex-wrap items-baseline gap-1">
                      <MoneyAmount
                        value={setup.statutoryPreview.paye.monthlyPaye}
                        currency="TTD"
                        size="sm"
                      />
                      /mo
                    </span>
                  ) : (
                    "No PAYE config"
                  )}
                </div>
              </div>

              <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                <p className="text-xs text-muted-foreground">Health Surcharge</p>
                <div className="mt-1.5 text-pretty text-sm font-medium">
                  {setup.statutoryPreview.health ? (
                    setup.statutoryPreview.health.exempt ? (
                      `Exempt (${setup.statutoryPreview.health.exemptionReason?.replaceAll("_", " ").toLowerCase()})`
                    ) : (
                      <span className="inline-flex flex-wrap items-baseline gap-1">
                        <MoneyAmount
                          value={
                            setup.statutoryPreview.health.periodAmount
                          }
                          currency="TTD"
                          size="sm"
                        />
                        /mo (
                        <MoneyAmount
                          value={
                            setup.statutoryPreview.health.weeklyAmount
                          }
                          size="sm"
                        />
                        /wk × {setup.statutoryPreview.health.weeksInPeriod})
                      </span>
                    )
                  ) : (
                    "No Health config"
                  )}
                </div>
              </div>
            </div>

            {!setup.employee.dateOfBirth ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Employee date of birth is not set — Health Surcharge age
                exemptions cannot be applied until DOB is captured on the
                employee record.
              </p>
            ) : null}
          </section>
        ) : null}

        {showBankSection ? (
          <section className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Landmark className="size-4 shrink-0 text-muted-foreground" />
                <SectionHeading>Payment instructions</SectionHeading>
                <Badge variant={primaryCount === 1 ? "success" : "warning"}>
                  {primaryCount === 1
                    ? "Primary remainder set"
                    : "Primary required"}
                </Badge>
              </div>

              {canAddAnotherAccount ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setBankAccounts((rows) => [
                      ...rows,
                      newBankAccount(
                        rows.length === 0,
                        defaultAccountHolderName(setup),
                      ),
                    ])
                  }
                >
                  <Plus />
                  Add destination
                </Button>
              ) : null}
            </div>

            <p className="mb-3 text-pretty text-xs text-muted-foreground">
              Fields align with First Citizens ACH entry: account holder
              (Individual Name), ABA/routing when known, account number, and
              Savings/Chequing (Payment Type). Employee number is used as
              Individual ID from HR. Purpose Code and Addenda are set on the
              bank export profile / batch — not per employee. Branch is not
              required for ACH.{" "}
              {canAddAnotherAccount
                ? `Mark one destination as primary — it receives the remainder after fixed amounts. Changing instructions after a posted run is prepared does not rewrite frozen payments.`
                : "Split deposits are disabled — one FULL_BALANCE destination only."}
            </p>

            {hasBaseSalary ? (
              <div className="mb-4 rounded-md border border-border/70 bg-muted/20 px-4 py-3">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">
                      Reference base salary
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                      <MoneyAmount
                        value={baseSalary}
                        currency={currency}
                        size="card"
                      />
                      <span className="text-xs font-normal text-muted-foreground">
                        (current contract)
                      </span>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                    <Badge
                      variant="outline"
                      className="max-w-full gap-1.5 truncate"
                    >
                      Allocated
                      <MoneyAmount
                        value={allocatedTotal}
                        currency={currency}
                        size="sm"
                        className="text-xs"
                      />
                    </Badge>
                    <Badge
                      variant={
                        exceedsSalary
                          ? "warning"
                          : primaryRemainder != null && primaryRemainder >= 0
                            ? "success"
                            : "outline"
                      }
                      className="gap-1.5"
                    >
                      Remainder
                      <MoneyAmount
                        value={primaryRemainder ?? 0}
                        currency={currency}
                        size="sm"
                        className="text-xs"
                      />
                    </Badge>
                  </div>
                </div>
                {exceedsSalary ? (
                  <p className="mt-2 text-xs text-destructive">
                    Fixed secondary amounts exceed base salary. Reduce them so
                    the primary remainder is at least zero.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="mb-4 rounded-md border border-border/70 bg-muted/20 px-4 py-3">
                <p className="text-sm font-medium">
                  No base salary available
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Add a current active contract with a base salary to
                  auto-calculate the primary remainder from secondary
                  amounts.
                </p>
              </div>
            )}

            <p className="mb-3 text-xs text-muted-foreground">
              A change to where pay goes waits under Bank changes until another payroll person approves it. The employee is told.
            </p>

            {state.fieldErrors?.bankAccounts && (
              <p className="mb-3 text-xs text-destructive">
                {state.fieldErrors.bankAccounts}
              </p>
            )}

            {bankAccounts.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm font-medium">No payment instructions</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Add at least one destination for bank transfer / ACH payments.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {bankAccounts.map((row) => (
                  <div
                    key={row.rowId}
                    className="grid min-w-0 gap-4 rounded-md border border-border/70 p-4 sm:grid-cols-2 xl:grid-cols-3"
                  >
                    <div className="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-1">
                      <FieldLabel htmlFor={`institution-${row.rowId}`}>
                        Bank / institution
                      </FieldLabel>
                      <FinancialInstitutionSelect
                        id={`institution-${row.rowId}`}
                        institutionId={row.institutionId}
                        bankName={row.bankName}
                        institutions={institutions}
                        onChange={({ institutionId, bankName }) => {
                          updateRow(row.rowId, {
                            institutionId,
                            bankName,
                            // Refill from the new institution on each change;
                            // keep manual value only for "Other".
                            routingNumber:
                              institutionId === OTHER_FINANCIAL_INSTITUTION_ID
                                ? row.routingNumber
                                : resolveInstitutionRouting(
                                    institutionId,
                                    institutions,
                                  ),
                          });
                        }}
                      />
                      {row.institutionId === OTHER_FINANCIAL_INSTITUTION_ID ? (
                        <Input
                          id={`bankName-${row.rowId}`}
                          value={row.bankName}
                          onChange={(event) =>
                            updateRow(row.rowId, {
                              bankName: event.target.value,
                            })
                          }
                          placeholder="Institution name"
                          required
                          className="mt-2"
                        />
                      ) : null}
                    </div>

                    <div className="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-3">
                      <label className="flex items-start gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={row.settlementMethod === "MANUAL"}
                          onChange={(event) =>
                            updateRow(row.rowId, {
                              settlementMethod: event.target.checked
                                ? "MANUAL"
                                : "ACH",
                              ...(event.target.checked
                                ? { routingNumber: "" }
                                : {}),
                            })
                          }
                        />
                        <span>
                          <span className="font-medium text-foreground">
                            Pay manually (not via ACH)
                          </span>
                          <span className="mt-0.5 block text-pretty">
                            {ACH_FIELD_HELP.settlementManual}
                          </span>
                        </span>
                      </label>
                    </div>

                    {row.settlementMethod === "ACH" ? (
                      <>
                        <div className="min-w-0 space-y-1.5">
                          <FieldLabel htmlFor={`routingNumber-${row.rowId}`}>
                            ABA / routing
                          </FieldLabel>
                          <Input
                            id={`routingNumber-${row.rowId}`}
                            value={row.routingNumber}
                            onChange={(event) =>
                              updateRow(row.rowId, {
                                routingNumber: event.target.value,
                              })
                            }
                            placeholder="Auto-filled when known"
                            className="font-mono text-sm"
                          />
                          <FieldHint className="mt-0 text-pretty">
                            Auto-filled from the institution when known; edit to
                            override. ACH uses this value when set.
                          </FieldHint>
                        </div>

                        <div className="min-w-0 space-y-1.5">
                          <FieldLabel htmlFor={`accountName-${row.rowId}`}>
                            Account holder (Individual Name)
                          </FieldLabel>
                          <Input
                            id={`accountName-${row.rowId}`}
                            value={row.accountName}
                            onChange={(event) =>
                              updateRow(row.rowId, {
                                accountName: event.target.value,
                              })
                            }
                            required
                          />
                        </div>

                        <div className="min-w-0 space-y-1.5">
                          <FieldLabel htmlFor={`accountNumber-${row.rowId}`}>
                            Account number
                          </FieldLabel>
                          <Input
                            id={`accountNumber-${row.rowId}`}
                            value={row.accountNumber}
                            onChange={(event) =>
                              updateRow(row.rowId, {
                                accountNumber: event.target.value,
                              })
                            }
                            required
                          />
                        </div>

                        <div className="min-w-0 space-y-1.5">
                          <FieldLabel htmlFor={`accountType-${row.rowId}`}>
                            Account type (Payment Type)
                          </FieldLabel>
                          <select
                            id={`accountType-${row.rowId}`}
                            className="h-9 w-full min-w-0 rounded-md border bg-background px-3 text-sm"
                            value={row.accountType}
                            onChange={(event) =>
                              updateRow(row.rowId, {
                                accountType:
                                  event.target.value === "CHEQUING"
                                    ? "CHEQUING"
                                    : "SAVINGS",
                              })
                            }
                            required
                          >
                            <option value="SAVINGS">
                              Savings → Savings Credit
                            </option>
                            <option value="CHEQUING">
                              Chequing → Checking Credit
                            </option>
                          </select>
                        </div>
                      </>
                    ) : (
                      <div className="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-2">
                        <p className="rounded-md border border-dashed border-border/80 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                          Manual destination — routing and ACH account details
                          are not required. Set the fixed amount below; pay this
                          institution outside the ACH file.
                        </p>
                        <FieldLabel htmlFor={`accountName-${row.rowId}`}>
                          Payee / reference (optional)
                        </FieldLabel>
                        <Input
                          id={`accountName-${row.rowId}`}
                          value={row.accountName}
                          onChange={(event) =>
                            updateRow(row.rowId, {
                              accountName: event.target.value,
                            })
                          }
                          placeholder="Optional note or payee name"
                        />
                      </div>
                    )}

                    <div className="min-w-0 space-y-1.5">
                      <FieldLabel htmlFor={`amount-${row.rowId}`}>
                        {row.isPrimary
                          ? `Remainder (${currency})`
                          : bankingFlags.percentageAllocationEnabled &&
                              row.splitMode === "percentage"
                            ? "Percentage (%)"
                            : `Amount (${currency})`}
                      </FieldLabel>
                      {row.isPrimary ? (
                        <div className="space-y-1">
                          <Input
                            id={`amount-${row.rowId}`}
                            value={
                              hasBaseSalary && primaryRemainder != null
                                ? primaryRemainder.toFixed(2)
                                : "Remainder"
                            }
                            disabled
                            readOnly
                            aria-invalid={
                              primaryRemainder != null && primaryRemainder < 0
                            }
                            className={
                              primaryRemainder != null && primaryRemainder < 0
                                ? "text-destructive"
                                : undefined
                            }
                          />
                          <p className="text-xs text-muted-foreground">
                            {hasBaseSalary
                              ? "Auto: salary − secondary amounts"
                              : "Remainder of pay (no salary to calculate)"}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {bankingFlags.percentageAllocationEnabled ? (
                            <div className="mb-1 flex gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant={
                                  row.splitMode === "fixed"
                                    ? "default"
                                    : "outline"
                                }
                                onClick={() =>
                                  updateRow(row.rowId, {
                                    splitMode: "fixed",
                                    percentage: "",
                                  })
                                }
                              >
                                Fixed
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant={
                                  row.splitMode === "percentage"
                                    ? "default"
                                    : "outline"
                                }
                                onClick={() =>
                                  updateRow(row.rowId, {
                                    splitMode: "percentage",
                                    amount: "",
                                  })
                                }
                              >
                                %
                              </Button>
                            </div>
                          ) : null}
                          {row.splitMode === "percentage" &&
                          bankingFlags.percentageAllocationEnabled ? (
                            <Input
                              id={`amount-${row.rowId}`}
                              type="number"
                              min={0.01}
                              max={100}
                              step={0.01}
                              value={row.percentage}
                              onChange={(event) =>
                                updateRow(row.rowId, {
                                  percentage: event.target.value,
                                })
                              }
                              required
                            />
                          ) : (
                            <Input
                              id={`amount-${row.rowId}`}
                              type="number"
                              min={0.01}
                              max={hasBaseSalary ? baseSalary : undefined}
                              step={0.01}
                              value={row.amount}
                              onChange={(event) =>
                                updateRow(row.rowId, {
                                  amount: event.target.value,
                                })
                              }
                              required
                              aria-invalid={exceedsSalary}
                            />
                          )}
                          {hasBaseSalary &&
                          row.splitMode === "fixed" &&
                          Number(row.amount) > baseSalary + Number.EPSILON ? (
                            <p className="text-xs text-destructive">
                              Amount exceeds base salary
                            </p>
                          ) : null}
                          {bankingFlags.percentageAllocationEnabled &&
                          !bankingFlags.postNetSplitEnabled ? (
                            <p className="text-xs text-muted-foreground">
                              % splits apply when POST_NET_SPLIT_ENABLED is on.
                            </p>
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-wrap items-end gap-2 pb-0.5 sm:col-span-2 xl:col-span-3">
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <input
                          type="radio"
                          name="primaryBankRow"
                          checked={row.isPrimary}
                          onChange={() => setPrimary(row.rowId)}
                        />
                        Primary
                      </label>
                      {row.settlementMethod === "MANUAL" ? (
                        <Badge variant="outline">Manual pay</Badge>
                      ) : null}

                      {(() => {
                        const live = setup.bankAccounts.find(
                          (account) => account.id === row.rowId,
                        );
                        if (!live) {
                          return null;
                        }
                        return (
                          <Badge
                            variant={
                              live.isVerified ||
                              live.verificationStatus === "VERIFIED"
                                ? "success"
                                : live.verificationStatus === "FAILED"
                                  ? "destructive"
                                  : "outline"
                            }
                          >
                            {live.verificationStatus ?? "UNVERIFIED"}
                          </Badge>
                        );
                      })()}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Remove bank account"
                        onClick={() => removeRow(row.rowId)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        <section>
          <div className="mb-4 flex items-center gap-2">
            <Wallet className="size-4 text-muted-foreground" />
            <SectionHeading>Pay elements (from current contract)</SectionHeading>
          </div>

          {setup.payElements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {setup.currentContract
                ? "The salary is not known yet. Pay elements appear once it is entered."
                : "No current active contract — pay elements will appear when a contract with a base salary is in place."}
            </p>
          ) : (
            <>
              {hasEditableAllowances ? (
                <p className="mb-3 text-xs text-muted-foreground">
                  Toggle Taxable on allowances to update the current contract.
                  Taxable allowances are included in NIS/PAYE taxable pay;
                  non-taxable remain in gross only. Amount and frequency are
                  edited on the contract.
                </p>
              ) : null}

              <div className="divide-y divide-border/70">
                {setup.payElements.map((element, index) => {
                  const allowanceId = element.contractAllowanceId ?? null;
                  const canEditTaxable =
                    element.source === "CONTRACT_ALLOWANCE" &&
                    allowanceId != null;

                  return (
                    <div
                      key={`${element.label}-${index}`}
                      className="grid min-w-0 gap-4 py-4 sm:grid-cols-2 xl:grid-cols-4"
                    >
                      <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                        <p className="text-pretty text-sm font-medium">
                          {element.label}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {element.source === "CONTRACT_SALARY"
                            ? "Contract base salary"
                            : "Contract allowance"}
                        </p>
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Amount</p>
                        <div className="mt-1.5">
                          <MoneyAmount
                            value={element.amount}
                            currency={element.currency}
                            size="card"
                          />
                        </div>
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">
                          Frequency
                        </p>
                        <p className="mt-1 text-sm font-medium">
                          {element.frequency}
                        </p>
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Taxable</p>
                        {canEditTaxable ? (
                          <label className="mt-1 flex items-center gap-2 text-sm font-medium">
                            <input
                              type="checkbox"
                              checked={
                                allowanceTaxable[allowanceId] ??
                                element.isTaxable
                              }
                              onChange={(event) =>
                                setAllowanceTaxable((current) => ({
                                  ...current,
                                  [allowanceId]: event.target.checked,
                                }))
                              }
                            />
                            Taxable
                          </label>
                        ) : (
                          <p className="mt-1 text-sm font-medium">Yes</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
        </div>

        {/* Save stays reachable at the bottom of a long form. */}
        <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-2 border-t bg-card px-4 py-3 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
          <span className="mr-auto text-sm text-muted-foreground">
            Changes apply to the next draft pay run.
          </span>
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={payrollHref} />}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={pending || (showBankSection && exceedsSalary)}
          >
            <Save />
            {pending ? "Saving…" : "Save payroll setup"}
          </Button>
        </div>
      </PageShell>
    </form>

    {(canVerifyInstructions ||
      canDeactivateInstructions ||
      setup.bankAccountHistory.length > 0) && (
      <PageShell size="lg" className="min-w-0 pt-0 sm:pt-0 md:pt-0 lg:pt-0">
        {(canVerifyInstructions || canDeactivateInstructions) &&
        setup.bankAccounts.length > 0 ? (
          <section className="mb-10">
            <SectionHeading>Verify or remove an account</SectionHeading>
            <p className="mt-1 text-xs text-muted-foreground">
              Verifying is separate from saving. Another payroll person approves
              a removal, and the account stays in the history below.
            </p>
            <div className="mt-4 space-y-3">
              {setup.bankAccounts.map((account) => (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border/70 px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {account.bankName} · {account.accountNumberLastFour
                        ? `••••${account.accountNumberLastFour}`
                        : "••••"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {account.verificationStatus ?? "UNVERIFIED"}
                      {account.dataSource ? ` · ${account.dataSource}` : ""}
                    </p>
                    <WhoDidWhat stacked className="mt-1" steps={account.people ?? []} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canVerifyInstructions &&
                    account.verificationStatus !== "VERIFIED" ? (
                      <InstructionActionForm
                        action={verifyPaymentInstruction}
                        hidden={{
                          accountId: account.id,
                          employeeId: setup.employee.id,
                        }}
                      >
                        <Button type="submit" size="sm" variant="outline">
                          Verify
                        </Button>
                      </InstructionActionForm>
                    ) : null}
                    {canDeactivateInstructions ? (
                      <InstructionActionForm
                        action={deactivatePaymentInstruction}
                        hidden={{
                          accountId: account.id,
                          employeeId: setup.employee.id,
                        }}
                      >
                        <Button type="submit" size="sm" variant="outline">
                          Remove
                        </Button>
                      </InstructionActionForm>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {setup.bankAccountHistory.length > 0 ? (
          <section className="mb-10">
            <SectionHeading>Instruction history</SectionHeading>
            <p className="mt-1 text-xs text-muted-foreground">
              Soft-deactivated and superseded payment instructions (retained for
              audit).
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="phone-cards w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Bank</th>
                    <th className="py-2 pr-4 font-medium">Account</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Source</th>
                    <th className="py-2 pr-4 font-medium">Effective</th>
                    <th className="py-2 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {setup.bankAccountHistory.map((row) => (
                    <tr key={row.id} className="border-b border-border/60">
                      <td className="py-2.5 pr-4">{row.bankName}</td>
                      <td data-label="Account" className="py-2.5 pr-4 font-mono text-xs">
                        {row.accountNumberMasked}
                      </td>
                      <td data-label="Status" className="py-2.5 pr-4">
                        <Badge variant="secondary">
                          {row.verificationStatus}
                        </Badge>
                      </td>
                      <td data-label="Source" className="py-2.5 pr-4">{row.dataSource}</td>
                      <td data-label="Effective" className="py-2.5 pr-4 text-xs text-muted-foreground">
                        {row.effectiveFrom.slice(0, 10)}
                        {row.archivedAt
                          ? ` → ${row.archivedAt.slice(0, 10)}`
                          : ""}
                      </td>
                      <td data-label="Reason" className="py-2.5 text-xs text-muted-foreground">
                        {row.changeReason ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </PageShell>
    )}
  </>
  );
}

/** Leaves a person out of the minimum wage check (an apprentice, a trainee), with the reason. */
function MinimumWageExemptField({ defaultExempt, defaultReason, error }: { defaultExempt: boolean; defaultReason: string; error: string | null }) {
  const [exempt, setExempt] = useState(defaultExempt);
  return (
    <div className="mt-3 grid gap-2" data-testid="minimum-wage-exempt">
      <label className="flex min-w-0 items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="minimumWageExempt"
          className="mt-0.5 shrink-0"
          checked={exempt}
          onChange={(event) => setExempt(event.target.checked)}
        />
        <span className="min-w-0">
          <span className="font-medium">Not checked against the minimum wage</span>
          <span className="mt-0.5 block text-pretty text-xs font-normal text-muted-foreground">
            Pay runs don&apos;t compare this person&apos;s rate with the minimum wage, for example an apprentice or trainee. It changes no pay.
          </span>
        </span>
      </label>
      {exempt ? (
        <div className="grid max-w-xl gap-1.5">
          <FieldLabel htmlFor="minimumWageExemptReason">Why</FieldLabel>
          <Input id="minimumWageExemptReason" name="minimumWageExemptReason" defaultValue={defaultReason} placeholder="e.g. Apprentice under the apprenticeship scheme" />
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
