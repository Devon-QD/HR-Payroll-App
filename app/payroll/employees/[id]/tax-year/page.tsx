import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PageActionsEnd,
  PageHeader,
} from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { AnnualPayeProjectionActions } from "@/src/modules/payroll/components/annual-paye-projection-actions";
import { AnnualPayeProjectionWorksheet } from "@/src/modules/payroll/components/annual-paye-projection-worksheet";
import { EmployeeEarningTreatmentOverridesPanel } from "@/src/modules/payroll/components/employee-earning-treatment-overrides-panel";
import { EmployeeStatutoryOverridesPanel } from "@/src/modules/payroll/components/employee-statutory-overrides-panel";
import { EmployeeTaxYearAdjustmentsPanel } from "@/src/modules/payroll/components/employee-tax-year-adjustments-panel";
import { getEmployeeTaxYearPage } from "@/src/modules/payroll/data/get-employee-tax-year-page";
import {
  requirePayrollEmployeeYearAccess,
  requireEmployeeInSessionOrganization,
} from "@/src/modules/payroll/data/require-payroll-access";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";

export const metadata: Metadata = {
  title: "Employee annual PAYE projection",
};

export const dynamic = "force-dynamic";

const METHOD_LABELS: Record<string, string> = {
  STANDARD_NON_CUMULATIVE: "Standard (non-cumulative)",
  STANDARD_CUMULATIVE: "Standard (cumulative)",
  PREVIOUS_INCOME_INCLUDED: "Previous income included",
  MANUAL_INSTRUCTION: "Manual instruction",
  SPECIAL_IRD_INSTRUCTION: "Special IRD instruction",
};

type TaxYearPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ year?: string }>;
};

function parseYear(raw: string | undefined, fallback: number): number {
  if (!raw?.trim()) {
    return fallback;
  }
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return fallback;
  }
  return year;
}

function MetaBlock({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="mt-0.5 text-sm font-medium text-foreground">{value}</div>
    </div>
  );
}

export default async function EmployeeTaxYearPage({
  params,
  searchParams,
}: TaxYearPageProps) {
  const capabilities = await requirePayrollEmployeeYearAccess();
  const { id } = await params;
  await requireEmployeeInSessionOrganization(id);
  const { year: yearParam } = await searchParams;
  const currentYear = taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));
  const taxYear = parseYear(yearParam, currentYear);

  const data = await getEmployeeTaxYearPage(id, taxYear);

  if (!data) {
    notFound();
  }

  const setupHref = `/payroll/employees/${id}`;
  const printHref = `/payroll/employees/${id}/tax-year/print?year=${taxYear}`;
  const canRequest =
    capabilities.can("payroll.setup") ||
    capabilities.can("payroll.manage") ||
    capabilities.can("payroll.statutory_override.request");
  const canDecide = canApprovePayroll(
    capabilities.permissions,
    "payroll.statutory_override.approve",
  );
  const canSaveProjection =
    capabilities.can("payroll.tax_projection.preview") ||
    capabilities.can("payroll.tax_projection.view") ||
    capabilities.can("payroll.setup") ||
    capabilities.can("payroll.manage");
  const canApproveProjection =
    capabilities.can("payroll.tax_projection.approve") ||
    capabilities.can("payroll.manage");
  const canApplyProjection =
    capabilities.can("payroll.tax_projection.apply") ||
    capabilities.can("payroll.manage");
  const canRequestAdjustment =
    capabilities.can("payroll.tax_adjustments.create") ||
    capabilities.can("payroll.setup") ||
    capabilities.can("payroll.manage");
  const canDecideAdjustment = canApprovePayroll(
    capabilities.permissions,
    "payroll.tax_adjustments.approve",
  );
  const canManageTreatment =
    capabilities.can("payroll.tax_treatment.override") ||
    capabilities.can("payroll.setup") ||
    capabilities.can("payroll.manage");

  const tax = data.taxProfile;
  const summary = data.taxProfileSummary;
  const prior = data.priorEmployment;
  const currency = data.projectionContext.currency;

  const yearLinks = [taxYear - 1, taxYear, taxYear + 1].filter(
    (y) => y >= 2000 && y <= 2100,
  );

  const sourceLabel =
    summary.source === "tax_profile" ? "Tax profile" : "Defaults";

  return (
    <PageShell size="lg">
      <PageHeader
        code={data.employee.employeeNumber}
        title={data.employee.displayName}
        section="Tax year"
        description={`Annual PAYE projection · ${taxYear}`}
        actions={
          <PageActionsEnd>
            {data.annualProjection ? (
              <Button
                nativeButton={false}
                size="sm"
                render={<Link href={printHref} />}
              >
                <Printer />
                Print
              </Button>
            ) : null}
            <OverflowMenu
              label="Tax year actions"
              items={[
                {
                  key: "month-history",
                  label: "Month history",
                  href: `/payroll/employees/${id}/payroll/${taxYear}`,
                },
                ...yearLinks
                  .filter((y) => y !== taxYear)
                  .map((y) => ({
                    key: `year-${y}`,
                    label: String(y),
                    href: `/payroll/employees/${id}/tax-year?year=${y}`,
                  })),
              ]}
            />
          </PageActionsEnd>
        }
      />

      <div className="space-y-8">
        <section className="space-y-3">
          <div className="space-y-1">
            <SectionHeading>Employee details</SectionHeading>
          </div>
          <div className="grid gap-3 rounded-md border border-border/70 bg-muted/20 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetaBlock label="Department" value={data.employee.departmentName ?? "—"} />
            <MetaBlock label="Position" value={data.employee.positionTitle ?? "—"} />
            <MetaBlock
              label="Hire date"
              value={data.employee.hireDate ?? "—"}
            />
            <MetaBlock
              label="Pay frequency"
              value={data.projectionContext.payFrequency}
            />
            <MetaBlock
              label="Basic salary"
              value={
                data.projectionContext.monthlyBasicSalary != null ? (
                  <MoneyAmount
                    value={data.projectionContext.monthlyBasicSalary}
                    currency={currency}
                    size="sm"
                  />
                ) : (
                  "—"
                )
              }
            />
            <MetaBlock
              label="Contract end"
              value={data.projectionContext.contractEndDate ?? "—"}
            />
          </div>
        </section>

        {data.annualProjection ? (
          <AnnualPayeProjectionWorksheet
            projection={data.annualProjection}
            currency={currency}
            payeConfigVersionLabel={
              data.projectionContext.payeConfigVersionLabel
            }
            isMidYearJoiner={prior.totals.recordCount > 0}
            printHref={printHref}
          />
        ) : (
          <p className="rounded-md border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
            No PAYE statutory schedule is in effect for {taxYear}. Configure
            rates under Settings → Statutory rates → PAYE.
          </p>
        )}

        <AnnualPayeProjectionActions
          employeeId={id}
          taxYear={taxYear}
          currency={currency}
          savedProjections={data.savedProjections}
          canSave={canSaveProjection}
          canApprove={canApproveProjection}
          canApply={canApplyProjection}
        />

        <EmployeeTaxYearAdjustmentsPanel
          employeeId={id}
          taxYear={taxYear}
          adjustments={data.taxYearAdjustments}
          canRequest={canRequestAdjustment}
          canDecide={canDecideAdjustment}
          currency={currency}
          currentUserId={capabilities.userId}
          canWithdrawAny={capabilities.can("payroll.manage")}
        />

        <EmployeeEarningTreatmentOverridesPanel
          employeeId={id}
          taxYear={taxYear}
          overrides={data.earningTreatmentOverrides}
          componentOptions={data.componentOptions}
          canManage={canManageTreatment}
          currentUserId={capabilities.userId}
          canWithdrawAny={capabilities.can("payroll.manage")}
        />

        <section className="space-y-3">
          <div className="space-y-1">
            <SectionHeading>Tax profile</SectionHeading>
            <p className="text-sm text-muted-foreground">
              Summary for calendar tax year {taxYear}. Edit on payroll setup.
              {summary.source !== "tax_profile" ? (
                <>
                  {" "}
                  Showing {sourceLabel.toLowerCase()} until a dedicated tax
                  profile is saved.
                </>
              ) : null}
            </p>
          </div>
          {summary.source !== "none" || tax ? (
            <div className="grid gap-3 rounded-md border border-border/70 bg-muted/20 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetaBlock
                label="Source"
                value={sourceLabel}
              />
              <MetaBlock
                label="Method"
                value={
                  METHOD_LABELS[summary.taxCalculationMethod] ??
                  summary.taxCalculationMethod
                }
              />
              <MetaBlock
                label="TD1 submitted"
                value={tax?.td1Submitted ? "Yes" : "No"}
              />
              <MetaBlock
                label="Cumulative"
                value={
                  summary.cumulativeCalculationEnabled ? "Enabled" : "Off"
                }
              />
              <MetaBlock
                label="Status"
                value={
                  summary.taxProfileStatus?.replaceAll("_", " ") ?? "—"
                }
              />
              <MetaBlock
                label="Personal allowance"
                value={
                  !tax?.td1Submitted ? (
                    "None (no TD1)"
                  ) : summary.personalAllowanceOverride != null ? (
                    <MoneyAmount
                      value={summary.personalAllowanceOverride}
                      currency={currency}
                      size="sm"
                    />
                  ) : (
                    "Statutory default"
                  )
                }
              />
              <MetaBlock
                label="TD1 other approved"
                value={
                  summary.td1OtherApprovedAnnual > 0 ||
                  summary.source !== "none" ? (
                    <MoneyAmount
                      value={summary.td1OtherApprovedAnnual}
                      currency={currency}
                      size="sm"
                    />
                  ) : (
                    "—"
                  )
                }
              />
              <MetaBlock
                label="Previous employment"
                value={
                  summary.previousEmploymentStatus === "PREVIOUS_EMPLOYMENT"
                    ? summary.previousEmploymentVerified
                      ? "Previous · verified"
                      : "Previous · incomplete"
                    : summary.previousEmploymentStatus ===
                        "NO_PREVIOUS_EMPLOYMENT"
                      ? "None this tax year"
                      : "Unknown — review required"
                }
              />
              {tax?.effectiveFrom ? (
                <MetaBlock label="Effective from" value={tax.effectiveFrom} />
              ) : null}
            </div>
          ) : (
            <p className="rounded-md border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
              No tax profile or payroll TD1 for {taxYear}. Create one on{" "}
              <Link
                href={setupHref}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                payroll setup
              </Link>
              .
            </p>
          )}
        </section>

        <section className="space-y-3">
          <div className="space-y-1">
            <SectionHeading>Prior employment YTD</SectionHeading>
            <p className="text-sm text-muted-foreground">
              Mid-year joiner totals from previous employers this tax year.
              Enter or edit on the employee payroll setup page (payslip
              worksheet). Saving recalculates open draft pay runs.
            </p>
          </div>
          {prior.totals.recordCount > 0 ? (
            <div className="grid gap-3 rounded-md border border-border/70 bg-muted/20 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetaBlock
                label="Taxable income"
                value={
                  <MoneyAmount
                    value={prior.totals.taxableIncomeYtd}
                    currency={currency}
                    size="sm"
                  />
                }
              />
              <MetaBlock
                label="PAYE deducted"
                value={
                  <MoneyAmount
                    value={prior.totals.payeDeductedYtd}
                    currency={currency}
                    size="sm"
                  />
                }
              />
              <MetaBlock
                label="NIS (employee)"
                value={
                  <MoneyAmount
                    value={prior.totals.nisEmployeeYtd}
                    currency={currency}
                    size="sm"
                  />
                }
              />
              <MetaBlock
                label="Health surcharge"
                value={
                  <MoneyAmount
                    value={prior.totals.healthSurchargeYtd}
                    currency={currency}
                    size="sm"
                  />
                }
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No active prior-employment records for {taxYear}.
            </p>
          )}
          {prior.records.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="phone-cards w-full min-w-[36rem] text-left text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Employer</th>
                    <th className="px-3 py-2 font-medium">As of</th>
                    <th className="px-3 py-2 font-medium">Taxable</th>
                    <th className="px-3 py-2 font-medium">PAYE</th>
                    <th className="px-3 py-2 font-medium">Entry</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {prior.records.map((row) => (
                    <tr key={row.id} className="border-b">
                      <td className="px-3 py-2.5">
                        <p className="font-medium">{row.employerName}</p>
                        {row.employerBirNumber ? (
                          <p className="text-xs text-muted-foreground">
                            BIR {row.employerBirNumber}
                          </p>
                        ) : null}
                        {row.grossEarningsYtd != null ? (
                          <p className="inline-flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
                            <span>Gross</span>
                            <MoneyAmount
                              value={Number(row.grossEarningsYtd)}
                              currency={row.currencyCode}
                              size="sm"
                            />
                            {row.nonTaxableAllowancesYtd != null ? (
                              <>
                                <span>− non-taxable</span>
                                <MoneyAmount
                                  value={Number(row.nonTaxableAllowancesYtd)}
                                  currency={row.currencyCode}
                                  size="sm"
                                />
                              </>
                            ) : null}
                          </p>
                        ) : null}
                      </td>
                      <td data-label="As of" className="px-3 py-2.5 tabular-nums">{row.asOfDate}</td>
                      <td data-label="Taxable" className="px-3 py-2.5">
                        <MoneyAmount
                          value={Number(row.taxableIncomeYtd)}
                          currency={row.currencyCode}
                          size="sm"
                        />
                      </td>
                      <td data-label="PAYE" className="px-3 py-2.5">
                        <MoneyAmount
                          value={Number(row.payeDeductedYtd)}
                          currency={row.currencyCode}
                          size="sm"
                        />
                      </td>
                      <td data-label="Entry" className="px-3 py-2.5 text-xs text-muted-foreground">
                        {row.taxableIncomeEntryMode === "WORKSHEET"
                          ? "Worksheet"
                          : "Direct"}
                      </td>
                      <td data-label="Status" className="px-3 py-2.5">
                        <Badge
                          variant={
                            row.status === "ACTIVE" ? "success" : "secondary"
                          }
                        >
                          {row.status}
                          {row.verified ? " · verified" : ""}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        <EmployeeStatutoryOverridesPanel
          employeeId={id}
          overrides={data.statutoryOverrides}
          canRequest={canRequest}
          canDecide={canDecide}
          currency={currency}
          taxYear={taxYear}
          employmentEndDate={
            data.projectionContext.employmentEndDate ??
            data.projectionContext.contractEndDate
          }
        />
      </div>
    </PageShell>
  );
}
