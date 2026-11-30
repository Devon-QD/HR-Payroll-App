import Link from "next/link";
import { CircleAlert, CircleCheck, CircleDollarSign } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  ListSearchFilters,
  type ActiveFilterChip,
} from "@/src/components/list-search-filters";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { cn } from "@/lib/utils";
import { MoneyAmount } from "@/src/components/money-amount";
import { BOARD_MEMBER_UI } from "@/src/modules/hr/lib/workforce-category";
import {
  PAY_RUN_PAYEE_GROUP_OPTIONS,
  payRunPayeeGroupLabel,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import type {
  PayrollSalariesData,
  PayrollSalariesFilters,
  PayrollSalaryRow,
} from "@/src/modules/payroll/lib/payroll-salaries-types";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Aggregate base, allowances, gross, and taxable pay for listed rows. */
function summarizeListedSalaries(rows: PayrollSalaryRow[]) {
  const byCurrency = new Map<
    string,
    {
      baseSalary: number;
      monthlyAllowances: number;
      grossPay: number;
      taxablePay: number;
    }
  >();

  for (const row of rows) {
    if (
      row.baseSalary == null &&
      row.monthlyAllowances == null &&
      row.grossPay == null &&
      row.monthlyTaxableEarnings == null
    ) {
      continue;
    }

    const currency = row.currency ?? "TTD";
    const current = byCurrency.get(currency) ?? {
      baseSalary: 0,
      monthlyAllowances: 0,
      grossPay: 0,
      taxablePay: 0,
    };

    if (row.baseSalary != null) {
      current.baseSalary += row.baseSalary;
    }
    if (row.monthlyAllowances != null) {
      current.monthlyAllowances += row.monthlyAllowances;
    }
    if (row.grossPay != null) {
      current.grossPay += row.grossPay;
    }
    if (row.monthlyTaxableEarnings != null) {
      current.taxablePay += row.monthlyTaxableEarnings;
    }

    byCurrency.set(currency, current);
  }

  return [...byCurrency.entries()]
    .map(([currency, amounts]) => ({
      currency,
      baseSalary: roundMoney(amounts.baseSalary),
      monthlyAllowances: roundMoney(amounts.monthlyAllowances),
      grossPay: roundMoney(amounts.grossPay),
      taxablePay: roundMoney(amounts.taxablePay),
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function PayrollSalariesDirectory({
  data,
  filters,
  canManage,
}: {
  data: PayrollSalariesData;
  filters: PayrollSalariesFilters;
  canManage: boolean;
}) {
  const filterValues = {
    query: filters.query,
    payeeGroup: filters.payeeGroup,
  };
  const salaryTotals = summarizeListedSalaries(data.rows);
  const hasMixedCurrencies = salaryTotals.length > 1;
  const isFiltered = Boolean(
    filters.query?.trim() || filters.payeeGroup,
  );
  const selectedGroupLabel = payRunPayeeGroupLabel(filters.payeeGroup);

  const chips: ActiveFilterChip[] = [];
  if (filters.payeeGroup && selectedGroupLabel) {
    chips.push({
      key: "payeeGroup",
      value: filters.payeeGroup,
      label: `Group: ${selectedGroupLabel}`,
    });
  }

  return (
    <>
      <ListSearchFilters
        basePath="/payroll/salaries"
        clearHref="/payroll/salaries"
        searchPlaceholder="Name or reference number"
        searchValue={filters.query ?? ""}
        values={filterValues}
        chips={chips}
        fields={[
          {
            type: "checkbox",
            name: "payeeGroup",
            label: "Payee group",
            options: PAY_RUN_PAYEE_GROUP_OPTIONS.map((option) => {
              const count =
                data.groupCounts.find((row) => row.value === option.value)
                  ?.count ?? 0;
              return {
                value: option.value,
                label: `${option.label} (${count})`,
              };
            }),
          },
        ]}
      />

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CircleDollarSign className="size-4 text-muted-foreground" />
            <SectionHeading>
              {selectedGroupLabel
                ? `${selectedGroupLabel} roster`
                : "Pay roster"}
            </SectionHeading>
          </div>
          <span className="text-xs text-muted-foreground">
            {data.totalCount}{" "}
            {data.totalCount === 1 ? "person" : "people"}
            {isFiltered ? " matching filters" : ""}
          </span>
        </div>

        {!filters.payeeGroup && data.groupCounts.some((g) => g.count > 0) ? (
          <div className="mb-4 flex flex-wrap gap-2">
            {data.groupCounts
              .filter((group) => group.count > 0)
              .map((group) => (
                <Link
                  key={group.value}
                  href={`/payroll/salaries?payeeGroup=${group.value}`}
                  className={cn(
                    "inline-flex min-h-10 items-center rounded-md border px-3 py-2 text-sm transition-colors",
                    group.value === "BOARD"
                      ? BOARD_MEMBER_UI.badge
                      : "border-border/70 text-muted-foreground hover:border-border hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  {group.label}: {group.count}
                </Link>
              ))}
          </div>
        ) : null}

        {data.rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {isFiltered
              ? "No payees match your filters."
              : "No active payees found."}
          </p>
        ) : (
          <>
            {salaryTotals.length > 0 ? (
              <div
                className="mb-6 rounded-lg border border-border/70 bg-muted/20 px-4 py-4"
                aria-label="Pay totals for listed people"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Listed totals
                    {selectedGroupLabel ? ` · ${selectedGroupLabel}` : ""}
                  </p>
                  {hasMixedCurrencies ? (
                    <p className="text-xs text-muted-foreground">
                      Mixed currencies — sums shown per currency
                    </p>
                  ) : null}
                </div>

                <div className="mt-3 space-y-4">
                  {salaryTotals.map((total) => (
                    <div
                      key={total.currency}
                      className="grid gap-x-8 gap-y-3 sm:max-w-4xl sm:grid-cols-2 lg:grid-cols-4"
                    >
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Total base pay
                          {hasMixedCurrencies ? ` (${total.currency})` : ""}
                        </p>
                        <div className="mt-1.5">
                          <MoneyAmount
                            value={total.baseSalary}
                            currency={total.currency}
                            size="card"
                          />
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Total allowances
                          {hasMixedCurrencies ? ` (${total.currency})` : ""}
                        </p>
                        <div className="mt-1.5">
                          <MoneyAmount
                            value={total.monthlyAllowances}
                            currency={total.currency}
                            size="card"
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          / month
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Total gross pay
                          {hasMixedCurrencies ? ` (${total.currency})` : ""}
                        </p>
                        <div className="mt-1.5">
                          <MoneyAmount
                            value={total.grossPay}
                            currency={total.currency}
                            size="card"
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {data.coveragePeriodLabel
                            ? `est. ${data.coveragePeriodLabel}`
                            : "/ month"}
                        </p>
                        <div className="mt-1.5">
                          <MoneyAmount
                            value={total.taxablePay}
                            currency={total.currency}
                            size="card"
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          / month
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="divide-y divide-border/70">
              <div className="hidden gap-4 border-b border-border/70 pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase xl:grid xl:grid-cols-[minmax(12rem,1.4fr)_9rem_8rem_7rem_7rem_7rem_7rem_auto]">
                <span>Person</span>
                <span>Department / role</span>
                <span>Pay frequency</span>
                <span className="text-right">Base pay</span>
                <span className="text-right">Allowances</span>
                <span className="text-right">Gross pay</span>
                <span className="text-right">Taxable pay</span>
                <span className="sr-only">Actions</span>
              </div>

              {data.rows.map((row) => {
                const setupHref = `/payroll/employees/${row.employeeId}`;
                const payslipHref = `${setupHref}/payslip?from=salaries`;
                const currency = row.currency ?? "TTD";
                const isBoard = row.workforceCategory === "BOARD";

                return (
                  <div
                    key={row.employeeId}
                    className="grid gap-4 py-5 xl:grid-cols-[minmax(12rem,1.4fr)_9rem_8rem_7rem_7rem_7rem_7rem_auto]"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{row.displayName}</p>
                        {isBoard ? (
                          <Badge
                            variant="outline"
                            className={BOARD_MEMBER_UI.badge}
                          >
                            Board
                          </Badge>
                        ) : (
                          <>
                            <Badge variant="outline">
                              {row.employeeNumber}
                            </Badge>
                            {row.workforceCategoryLabel ? (
                              <Badge variant="outline">
                                {row.workforceCategoryLabel}
                              </Badge>
                            ) : null}
                          </>
                        )}
                        {row.isReady ? (
                          <Badge variant="success">
                            <CircleCheck />
                            Ready
                          </Badge>
                        ) : (
                          <Badge variant="warning">
                            <CircleAlert />
                            Not ready
                          </Badge>
                        )}
                      </div>
                      {!row.hasCurrentContract ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          No current active contract
                        </p>
                      ) : null}
                      {row.coverageNote ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {data.coveragePeriodLabel
                            ? `${data.coveragePeriodLabel}: `
                            : ""}
                          {row.coverageNote}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <p className="text-xs text-muted-foreground xl:hidden">
                        Department / role
                      </p>
                      <p className="mt-1 text-sm font-medium xl:mt-0">
                        {isBoard
                          ? (row.positionTitle ?? "Board member")
                          : (row.departmentName ?? "Unassigned")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isBoard
                          ? (row.departmentName ?? "No department")
                          : (row.positionTitle ?? "No position")}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-muted-foreground xl:hidden">
                        Pay frequency
                      </p>
                      <p className="mt-1 text-sm font-medium xl:mt-0">
                        {row.payFrequency ? label(row.payFrequency) : "Not set"}
                      </p>
                      {row.currency ? (
                        <p className="text-xs text-muted-foreground">
                          {row.currency}
                        </p>
                      ) : null}
                    </div>

                    <div className="xl:text-right">
                      <p className="text-xs text-muted-foreground xl:hidden">
                        Base pay
                      </p>
                      <div className="mt-1 xl:mt-0 xl:flex xl:justify-end">
                        {row.baseSalary != null ? (
                          <MoneyAmount
                            value={row.baseSalary}
                            currency={currency}
                            size="sm"
                            align="end"
                          />
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </div>
                    </div>

                    <div className="xl:text-right">
                      <p className="text-xs text-muted-foreground xl:hidden">
                        Allowances
                      </p>
                      <div className="mt-1 xl:mt-0 xl:flex xl:justify-end">
                        {row.monthlyAllowances != null ? (
                          <MoneyAmount
                            value={row.monthlyAllowances}
                            currency={currency}
                            size="sm"
                            align="end"
                          />
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {data.coveragePeriodLabel
                          ? `est. ${data.coveragePeriodLabel}`
                          : "/ month"}
                      </p>
                    </div>

                    <div className="xl:text-right">
                      <p className="text-xs text-muted-foreground xl:hidden">
                        Gross pay
                      </p>
                      <div className="mt-1 xl:mt-0 xl:flex xl:justify-end">
                        {row.grossPay != null ? (
                          <MoneyAmount
                            value={row.grossPay}
                            currency={currency}
                            size="sm"
                            align="end"
                          />
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {data.coveragePeriodLabel
                          ? `est. ${data.coveragePeriodLabel}`
                          : "/ month"}
                      </p>
                    </div>

                    <div className="xl:text-right">
                      <p className="text-xs text-muted-foreground xl:hidden">
                        Taxable pay
                      </p>
                      <div className="mt-1 xl:mt-0 xl:flex xl:justify-end">
                        {row.monthlyTaxableEarnings != null ? (
                          <MoneyAmount
                            value={row.monthlyTaxableEarnings}
                            currency={currency}
                            size="sm"
                            align="end"
                          />
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {data.coveragePeriodLabel
                          ? `est. ${data.coveragePeriodLabel}`
                          : "/ month"}
                      </p>
                    </div>

                    <div className="flex items-center justify-end">
                      <OverflowMenu
                        label={`Actions for ${row.displayName}`}
                        testId={`salary-row-${row.employeeId}`}
                        items={[
                          {
                            key: "payslip",
                            label: "View payslip",
                            href: payslipHref,
                          },
                          ...(canManage
                            ? [
                                {
                                  key: "setup",
                                  label: "Setup",
                                  href: setupHref,
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </>
  );
}
