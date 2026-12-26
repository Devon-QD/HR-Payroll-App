import Link from "next/link";
import { Gift } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import {
  AccrualPostForm,
  PaidRemitForm,
  RemittedCorrectForm,
  UnpaidRowActions,
} from "@/src/modules/payroll/components/gratuity-action-forms";
import { GratuityApprovals } from "@/src/modules/payroll/components/gratuity-approvals";
import type {
  DraftPayRunForGratuity,
  GratuityBudgetForYear,
  GratuitySettlementListItem,
} from "@/src/modules/payroll/data/get-gratuity-settlements";
import type { GratuityAccrualListItem } from "@/src/modules/payroll/services/gratuity-accruals";

export type GratuityTab = "unpaid" | "paid" | "budget" | "accruals";

export type GratuityBudgetScenarioView = {
  rateOverridePercent: number | null;
  onlyCommitted: boolean;
  excludePendingEstimates: boolean;
  label: string;
};

function statusBadgeVariant(
  status: string,
): "default" | "secondary" | "success" | "warning" | "destructive" | "outline" {
  switch (status) {
    case "PAID":
      return "success";
    case "APPROVED":
    case "SCHEDULED":
      return "default";
    case "CALCULATED":
      return "secondary";
    case "ESTIMATED":
    case "PENDING_ESTIMATE":
      return "warning";
    case "INELIGIBLE":
    case "VOID":
      return "destructive";
    default:
      return "outline";
  }
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function Money({
  value,
  currency = "TTD",
  className,
}: {
  value: string;
  currency?: string;
  className?: string;
}) {
  return (
    <MoneyAmount
      value={value}
      currency={currency}
      size="sm"
      align="end"
      className={className}
    />
  );
}

export function GratuityWorkspace({
  year,
  tab,
  unpaid,
  paid,
  budget,
  accruals,
  scenario,
  draftPayRuns,
  canManage,
  tabCounts,
}: {
  year: number;
  tab: GratuityTab;
  unpaid: GratuitySettlementListItem[];
  paid: GratuitySettlementListItem[];
  budget: GratuityBudgetForYear | null;
  accruals: GratuityAccrualListItem[];
  scenario: GratuityBudgetScenarioView | null;
  draftPayRuns: DraftPayRunForGratuity[];
  canManage: boolean;
  /** Optional counts for inactive tabs (omit to hide badges). */
  tabCounts?: Partial<Record<GratuityTab, number>>;
}) {
  const tabs: { id: GratuityTab; label: string; count?: number }[] = [
    { id: "unpaid", label: "Unpaid", count: tabCounts?.unpaid ?? unpaid.length },
    { id: "paid", label: "Paid", count: tabCounts?.paid ?? paid.length },
    {
      id: "accruals",
      label: "Accruals",
      count: tabCounts?.accruals ?? accruals.length,
    },
    { id: "budget", label: "Budget" },
  ];

  return (
    <>
      <form
        method="get"
        action="/payroll/gratuity"
        className="mb-6 flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="tab" value={tab} />
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">Year</span>
          <Input
            type="number"
            name="year"
            min={2000}
            max={2100}
            defaultValue={year}
            className="w-[8rem]"
            required
          />
        </label>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      <div className="mb-6 flex flex-wrap gap-1 border-b border-border/70 pb-px">
        {tabs.map((item) => {
          const active = tab === item.id;
          const href = `/payroll/gratuity?year=${year}&tab=${item.id}`;

          return (
            <Link
              key={item.id}
              href={href}
              prefetch={false}
              className={[
                "inline-flex items-center gap-1.5 rounded-t-md px-3 py-2 text-sm transition-colors",
                active
                  ? "rounded-xl border border-b-0 border-border/70 bg-background font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              ].join(" ")}
            >
              {item.label}
              {item.count != null ? (
                <span className="text-xs text-muted-foreground">
                  ({item.count})
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {tab === "unpaid" ? (
        <UnpaidTable
          year={year}
          rows={unpaid}
          draftPayRuns={draftPayRuns}
          canManage={canManage}
        />
      ) : null}
      {tab === "paid" ? (
        <PaidTable year={year} rows={paid} canManage={canManage} />
      ) : null}
      {tab === "accruals" ? (
        <AccrualsPanel year={year} rows={accruals} canManage={canManage} />
      ) : null}
      {tab === "budget" && budget && scenario ? (
        <BudgetPanel year={year} budget={budget} scenario={scenario} />
      ) : null}
    </>
  );
}

function UnpaidTable({
  year,
  rows,
  draftPayRuns,
  canManage,
}: {
  year: number;
  rows: GratuitySettlementListItem[];
  draftPayRuns: DraftPayRunForGratuity[];
  canManage: boolean;
}) {
  return (
    <section>
      <div className="mb-4 flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Gift className="size-4 text-muted-foreground" />
          <SectionHeading>Unpaid settlements ending in {year}</SectionHeading>
        </div>
        <p className="text-sm text-muted-foreground">
          Estimates appear for the calendar year each contract ends. If one ends
          early, choose what the person gets.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full min-w-[64rem] text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Employee</th>
              <th className="px-3 py-2 font-medium">Contract</th>
              <th className="px-3 py-2 font-medium">Period end</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Gross</th>
              <th className="px-3 py-2 text-right font-medium">Tax</th>
              <th className="px-3 py-2 text-right font-medium">Net</th>
              {canManage ? (
                <th className="px-3 py-2 font-medium">Actions</th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={canManage ? 8 : 7}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  No unpaid gratuity for contracts ending in {year}. Change the
                  year to match the contract period end date.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.contractId} className="border-b border-border/50">
                  <td className="px-3 py-3">
                    <Link
                      href={`/people/employees/${row.employeeId}`}
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {row.employeeName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {row.employeeNumber}
                    </p>
                  </td>
                  <td data-label="Contract" className="px-3 py-3">
                    <Link
                      href={`/people/employees/${row.employeeId}/contracts/${row.contractId}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {row.jobTitle}
                    </Link>
                  </td>
                  <td data-label="Period end" className="px-3 py-3 tabular-nums">
                    {row.contractEndDate
                      ? formatDisplayDate(row.contractEndDate)
                      : "—"}
                    {row.earlyExit ? (
                      <p className="text-xs text-muted-foreground">
                        Ends early. Was{" "}
                        {formatDisplayDate(row.earlyExit.originalEndDate)}
                      </p>
                    ) : null}
                  </td>
                  <td data-label="Status" className="px-3 py-3">
                    {row.earlyExit?.choice === "NONE" ? (
                      <Badge variant="secondary">NO GRATUITY</Badge>
                    ) : (
                      <Badge variant={statusBadgeVariant(row.status)}>
                        {statusLabel(row.status)}
                      </Badge>
                    )}
                    <div className="mt-1.5 max-w-60">
                      <GratuityApprovals approvals={row.approvals} stacked />
                    </div>
                  </td>
                  <td data-label="Gross" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.grossAmount} currency={row.currency} />
                  </td>
                  <td data-label="Tax" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.taxAmount} currency={row.currency} />
                  </td>
                  <td data-label="Net" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.netAmount} currency={row.currency} />
                  </td>
                  {canManage ? (
                    <td data-label="Actions" className="px-3 py-3">
                      <UnpaidRowActions
                        row={{
                          contractId: row.contractId,
                          settlementId: row.settlementId,
                          status: row.status,
                          employeeName: row.employeeName,
                          onPayRun: row.payRunId != null,
                          taxRemittance: row.taxRemittanceStatus === "REMITTED" ? { reference: row.taxRemittanceReference, remittedAt: row.taxRemittedAt } : null,
                          earlyExit: row.earlyExit,
                        }}
                        draftPayRuns={draftPayRuns}
                      />
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PaidTable({
  year,
  rows,
  canManage,
}: {
  year: number;
  rows: GratuitySettlementListItem[];
  canManage: boolean;
}) {
  return (
    <section>
      <div className="mb-4 flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Gift className="size-4 text-muted-foreground" />
          <SectionHeading>Paid settlements ending in {year}</SectionHeading>
        </div>
        <p className="text-sm text-muted-foreground">
          Paid rows are listed by the contract period end year.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full min-w-[60rem] text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Employee</th>
              <th className="px-3 py-2 font-medium">Paid at</th>
              <th className="px-3 py-2 text-right font-medium">Gross</th>
              <th className="px-3 py-2 text-right font-medium">Tax</th>
              <th className="px-3 py-2 text-right font-medium">Net</th>
              <th className="px-3 py-2 font-medium">Pay run</th>
              <th className="px-3 py-2 font-medium">Remittance</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  No paid gratuity for contracts ending in {year}.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={row.settlementId ?? row.contractId}
                  className="border-b border-border/50"
                >
                  <td className="px-3 py-3">
                    <Link
                      href={`/people/employees/${row.employeeId}/contracts/${row.contractId}`}
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {row.employeeName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {row.employeeNumber}
                    </p>
                  </td>
                  <td data-label="Paid at" className="px-3 py-3 tabular-nums">
                    {row.paidAt
                      ? formatDisplayDate(row.paidAt.slice(0, 10))
                      : "—"}
                    <div className="mt-1.5 max-w-60">
                      <GratuityApprovals approvals={row.approvals} stacked />
                    </div>
                  </td>
                  <td data-label="Gross" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.grossAmount} currency={row.currency} />
                  </td>
                  <td data-label="Tax" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.taxAmount} currency={row.currency} />
                  </td>
                  <td data-label="Net" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.netAmount} currency={row.currency} />
                  </td>
                  <td data-label="Pay run" className="px-3 py-3">
                    {row.payRunId ? (
                      <Link
                        href={`/payroll/runs/${row.payRunId}`}
                        className="underline-offset-2 hover:underline"
                      >
                        View run
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td data-label="Remittance" className="px-3 py-3">
                    <div className="flex flex-col gap-2">
                      <Badge
                        variant={
                          row.taxRemittanceStatus === "REMITTED"
                            ? "success"
                            : row.taxRemittanceStatus === "PENDING"
                              ? "warning"
                              : "outline"
                        }
                      >
                        {statusLabel(row.taxRemittanceStatus ?? "N/A")}
                      </Badge>
                      {canManage &&
                      row.settlementId &&
                      row.taxRemittanceStatus === "PENDING" &&
                      Number(row.taxAmount) > 0 ? (
                        <PaidRemitForm settlementId={row.settlementId} />
                      ) : null}
                      {canManage &&
                      row.settlementId &&
                      row.taxRemittanceStatus === "REMITTED" ? (
                        <RemittedCorrectForm
                          settlementId={row.settlementId}
                          reference={row.taxRemittanceReference}
                          remittedAt={row.taxRemittedAt}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AccrualsPanel({
  year,
  rows,
  canManage,
}: {
  year: number;
  rows: GratuityAccrualListItem[];
  canManage: boolean;
}) {
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Gift className="size-4 text-muted-foreground" />
          <SectionHeading>{year} accrual entries</SectionHeading>
        </div>
        <AccrualPostForm canManage={canManage} />
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full min-w-[56rem] text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Period</th>
              <th className="px-3 py-2 font-medium">Employee</th>
              <th className="px-3 py-2 font-medium">Contract</th>
              <th className="px-3 py-2 text-right font-medium">
                Gross obligation
              </th>
              <th className="px-3 py-2 text-right font-medium">
                Accrued to date
              </th>
              <th className="px-3 py-2 text-right font-medium">
                Period accrual
              </th>
              <th className="px-3 py-2 font-medium">Posted</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  No gratuity accrual entries for this year.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-border/50">
                  <td className="px-3 py-3 tabular-nums">{row.periodKey}</td>
                  <td data-label="Employee" className="px-3 py-3">
                    <p className="font-medium">{row.employeeName}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.employeeNumber}
                    </p>
                  </td>
                  <td data-label="Contract" className="px-3 py-3">{row.jobTitle}</td>
                  <td data-label="Gross obligation" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.grossObligation} currency={row.currency} />
                  </td>
                  <td data-label="Accrued to date" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.accruedToDate} currency={row.currency} />
                  </td>
                  <td data-label="Period accrual" className="px-3 py-3 text-right tabular-nums">
                    <Money value={row.periodAccrualAmount} currency={row.currency} />
                  </td>
                  <td data-label="Posted" className="px-3 py-3 tabular-nums">
                    {formatDisplayDate(row.postedAt.slice(0, 10))}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BudgetPanel({
  year,
  budget,
  scenario,
}: {
  year: number;
  budget: GratuityBudgetForYear;
  scenario: GratuityBudgetScenarioView;
}) {
  return (
    <div className="space-y-6 sm:space-y-8">
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <Gift className="size-4 text-muted-foreground" />
            <SectionHeading>{budget.year} budget summary</SectionHeading>
          </div>
          <Badge variant="outline">{budget.scenario.label}</Badge>
        </div>

        <form
          method="get"
          action="/payroll/gratuity"
          className="mb-6 flex flex-wrap items-end gap-3 rounded-md border border-border/70 p-3"
        >
          <input type="hidden" name="tab" value="budget" />
          <input type="hidden" name="year" value={year} />
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Rate override %</span>
            <Input
              type="number"
              name="rateOverride"
              min={0}
              max={100}
              step="0.01"
              defaultValue={
                scenario.rateOverridePercent != null
                  ? scenario.rateOverridePercent
                  : ""
              }
              className="w-[8rem]"
              placeholder="Policy"
            />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              name="onlyCommitted"
              value="1"
              defaultChecked={scenario.onlyCommitted}
              className="size-4 rounded border border-input"
            />
            <span>Only committed</span>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              name="excludePending"
              value="1"
              defaultChecked={scenario.excludePendingEstimates}
              className="size-4 rounded border border-input"
            />
            <span>Exclude pending estimates</span>
          </label>
          <Button type="submit" variant="outline" size="sm">
            Apply scenario
          </Button>
        </form>

        <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Salary outlay</p>
            <div className="mt-1.5">
              <MoneyAmount value={budget.salaryBudget} size="card" />
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              Expected gratuity (net)
            </p>
            <div className="mt-1.5">
              <MoneyAmount value={budget.expectedGratuityNet} size="card" />
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Committed</p>
            <div className="mt-1.5">
              <MoneyAmount value={budget.committedGratuityNet} size="card" />
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Paid</p>
            <div className="mt-1.5">
              <MoneyAmount value={budget.paidGratuityNet} size="card" />
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              Unpaid (expected − paid)
            </p>
            <div className="mt-1.5">
              <MoneyAmount value={budget.unpaidGratuityNet} size="card" />
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Contracts ending</p>
            <p className="mt-1.5 text-sm font-semibold tabular-nums">
              {budget.contractsEnding}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Expected gross / tax</p>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
              <MoneyAmount value={budget.expectedGratuityGross} size="card" />
              <span className="text-muted-foreground">/</span>
              <MoneyAmount value={budget.expectedGratuityTax} size="card" />
            </div>
          </div>
        </div>
      </section>

      <section>
        <SectionHeading className="mb-4">Monthly breakdown</SectionHeading>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="phone-cards w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Month</th>
                <th className="px-3 py-2 text-right font-medium">Salary</th>
                <th className="px-3 py-2 text-right font-medium">
                  Gratuity (net)
                </th>
              </tr>
            </thead>
            <tbody>
              {budget.byMonth.map((month) => (
                <tr key={month.month} className="border-b border-border/50">
                  <td className="px-3 py-2">{month.label}</td>
                  <td data-label="Salary" className="px-3 py-2 text-right tabular-nums">
                    <Money value={month.salaryOutlay} />
                  </td>
                  <td data-label="Gratuity (net)" className="px-3 py-2 text-right tabular-nums">
                    <Money value={month.gratuityNet} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <SectionHeading className="mb-4">
          Contracts ending this year
        </SectionHeading>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="phone-cards w-full min-w-[56rem] text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Employee</th>
                <th className="px-3 py-2 font-medium">End date</th>
                <th className="px-3 py-2 text-right font-medium">Months</th>
                <th className="px-3 py-2 text-right font-medium">
                  Salary outlay
                </th>
                <th className="px-3 py-2 text-right font-medium">Gross</th>
                <th className="px-3 py-2 text-right font-medium">Net</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {budget.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-3 py-8 text-center text-muted-foreground"
                  >
                    No gratuity-eligible contracts ending in {budget.year}.
                  </td>
                </tr>
              ) : (
                budget.rows.map((row) => (
                  <tr
                    key={row.contractId}
                    className="border-b border-border/50"
                  >
                    <td className="px-3 py-3">
                      <p className="font-medium">{row.employeeName}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.employeeNumber} · {row.jobTitle}
                      </p>
                    </td>
                    <td data-label="End date" className="px-3 py-3 tabular-nums">
                      {row.contractEndDate
                        ? formatDisplayDate(row.contractEndDate)
                        : "—"}
                    </td>
                    <td data-label="Months" className="px-3 py-3 text-right tabular-nums">
                      {row.monthsInYear}
                    </td>
                    <td data-label="Salary outlay" className="px-3 py-3 text-right tabular-nums">
                      <Money value={row.salaryOutlay} />
                    </td>
                    <td data-label="Gross" className="px-3 py-3 text-right tabular-nums">
                      <Money value={row.grossAmount} />
                    </td>
                    <td data-label="Net" className="px-3 py-3 text-right tabular-nums">
                      <Money value={row.netAmount} />
                    </td>
                    <td data-label="Status" className="px-3 py-3">
                      <Badge variant={statusBadgeVariant(row.settlementStatus)}>
                        {statusLabel(row.settlementStatus)}
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
