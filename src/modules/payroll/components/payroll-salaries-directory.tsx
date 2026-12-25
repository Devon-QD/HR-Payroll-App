import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { ListSearchFilters } from "@/src/components/list-search-filters";
import { MoneyAmount } from "@/src/components/money-amount";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { listHref, parseSortOrder, sortRows, type ListUrlState } from "@/src/lib/collection-url";
import { formatMoney } from "@/src/lib/format";
import { SegmentLinks } from "@/src/modules/payroll/components/segment-links";
import { PAY_BASIS_PER } from "@/src/modules/payroll/lib/pay-basis";
import { taxableIfDifferent } from "@/src/modules/payroll/lib/salary-taxable";
import type {
  PayrollSalariesData,
  PayrollSalariesFilters,
  PayrollSalaryRow,
} from "@/src/modules/payroll/lib/payroll-salaries-types";

const PAY_FREQUENCY_LABEL = (value: string) => {
  const words = value.replaceAll("_", " ").toLowerCase();
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
};

/** "Full month", "18 of 31 days": how much of this month is paid. */
function monthCover(row: PayrollSalaryRow): string {
  if (!row.hasCurrentContract && row.paidDays === 0) return "No contract";
  if (row.unpaidGapDays > 0) return `${row.paidDays} of ${row.paidDays + row.unpaidGapDays} days`;
  return row.segmentCount > 1 ? `Full month, ${row.segmentCount} contracts` : "Full month";
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Add up base, allowances and gross for listed rows. */
function summarizeListedSalaries(rows: PayrollSalaryRow[]) {
  const byCurrency = new Map<
    string,
    {
      baseSalary: number;
      monthlyAllowances: number;
      grossPay: number;
    }
  >();

  for (const row of rows) {
    if (
      row.baseSalary == null &&
      row.monthlyAllowances == null &&
      row.grossPay == null
    ) {
      continue;
    }

    const currency = row.currency ?? "TTD";
    const current = byCurrency.get(currency) ?? {
      baseSalary: 0,
      monthlyAllowances: 0,
      grossPay: 0,
    };

    // Daily and hourly rates are not monthly amounts, so they stay out of the total.
    if (row.baseSalary != null && row.payBasis === "SALARIED") {
      current.baseSalary += row.baseSalary;
    }
    if (row.monthlyAllowances != null) {
      current.monthlyAllowances += row.monthlyAllowances;
    }
    if (row.grossPay != null) {
      current.grossPay += row.grossPay;
    }

    byCurrency.set(currency, current);
  }

  return [...byCurrency.entries()]
    .map(([currency, amounts]) => ({
      currency,
      baseSalary: roundMoney(amounts.baseSalary),
      monthlyAllowances: roundMoney(amounts.monthlyAllowances),
      grossPay: roundMoney(amounts.grossPay),
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

function MoneyCell({ value, currency }: { value: number | null; currency: string | null }) {
  return value != null ? (
    // The totals above say the usual currency once; only a different one is named here.
    <MoneyAmount value={value} currency={currency ?? undefined} showCurrency={Boolean(currency)} size="sm" align="end" />
  ) : (
    <span className="text-sm text-muted-foreground">Not set</span>
  );
}

const SALARY_SORT_ACCESSORS: Record<
  string,
  (row: PayrollSalaryRow) => string | number | null
> = {
  name: (row) => row.displayName,
  department: (row) => row.departmentName,
  base: (row) => row.baseSalary,
  allowances: (row) => row.monthlyAllowances,
  gross: (row) => row.grossPay,
  month: (row) => row.paidDays,
};

export function PayrollSalariesDirectory({
  data,
  filters,
  canManage,
  sort,
}: {
  data: PayrollSalariesData;
  filters: PayrollSalariesFilters;
  canManage: boolean;
  /** Column sort from the URL (rows are sorted in memory). */
  sort?: { field?: string; order?: string };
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
  const mainCurrency = hasMixedCurrencies ? null : (salaryTotals[0]?.currency ?? "TTD");
  const otherCurrency = (row: PayrollSalaryRow) => {
    const currency = row.currency ?? "TTD";
    return currency === mainCurrency ? null : currency;
  };
  const monthName = data.coveragePeriodLabel.split(" ")[0] || "This month";
  const everyone = data.groupCounts.reduce((sum, group) => sum + group.count, 0);
  const sortField =
    sort?.field && sort.field in SALARY_SORT_ACCESSORS ? sort.field : undefined;
  const sortOrder = parseSortOrder(sort?.order);
  const sortedRows = sortField
    ? sortRows(data.rows, SALARY_SORT_ACCESSORS[sortField], sortOrder)
    : data.rows;
  const listUrl: ListUrlState = {
    basePath: "/payroll/salaries",
    params: {
      ...filterValues,
      sort: sortField,
      order: sortField ? sortOrder : undefined,
    },
  };

  const groupHref = (payeeGroup?: string) =>
    listHref({ ...listUrl, params: { ...listUrl.params, payeeGroup } });

  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <SegmentLinks
          label="Show by group"
          items={[
            ...data.groupCounts
              .filter((group) => group.count > 0)
              .map((group) => ({
                key: group.value,
                label: group.label,
                count: group.count,
                href: groupHref(group.value),
                active: filters.payeeGroup === group.value,
              })),
            { key: "everyone", label: "Everyone", count: everyone, href: groupHref(), active: !filters.payeeGroup },
          ]}
        />
        <div className="min-w-0 flex-1 basis-72">
          <ListSearchFilters
            basePath="/payroll/salaries"
            clearHref="/payroll/salaries"
            searchPlaceholder="Name or number"
            searchValue={filters.query ?? ""}
            values={listUrl.params}
            savedViews={{ listId: "payroll-salaries", currentHref: listHref(listUrl) }}
            fields={[]}
            openControls
          />
        </div>
      </div>

      <section>
        {data.rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {isFiltered ? "Nobody matches your search." : "No active people found."}
          </p>
        ) : (
          <>
            {salaryTotals.map((total) => (
              <dl
                key={total.currency}
                aria-label={`Totals in ${total.currency} for the people listed`}
                className="mb-4 grid gap-4 rounded-xl border border-border bg-card px-5 py-4 sm:grid-cols-3"
              >
                <div>
                  <dt className="text-xs text-muted-foreground">Base pay a month, {total.currency}</dt>
                  <dd className="mt-0.5"><MoneyAmount value={total.baseSalary} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Allowances in {monthName}, {total.currency}</dt>
                  <dd className="mt-0.5"><MoneyAmount value={total.monthlyAllowances} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Gross in {monthName}, {total.currency}</dt>
                  <dd className="mt-0.5"><MoneyAmount value={total.grossPay} className="text-xl" /></dd>
                </div>
              </dl>
            ))}

            <DataTable
              caption="Salaries"
              rows={sortedRows}
              getRowId={(row) => row.employeeId}
              url={listUrl}
              sort={{ field: sortField, order: sortOrder }}
              minWidthClassName="md:min-w-[860px]"
              stickyHeader={false}
              columns={[
                {
                  id: "person",
                  header: "Person",
                  sortKey: "name",
                  cell: (row) => (
                    <>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{row.displayName}</span>
                        {row.isReady ? null : <Badge variant="warning">Not ready to pay</Badge>}
                      </span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {[row.employeeNumber, row.workforceCategoryLabel].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  ),
                },
                {
                  id: "department",
                  header: "Department and job",
                  sortKey: "department",
                  cell: (row) => (
                    <>
                      {row.departmentName ?? "Unassigned"}
                      <span className="block text-xs text-muted-foreground">
                        {row.positionTitle ?? (row.workforceCategory === "BOARD" ? "Board member" : "No position")}
                      </span>
                    </>
                  ),
                },
                {
                  id: "base",
                  header: "Base pay",
                  sortKey: "base",
                  defaultOrder: "desc",
                  align: "end",
                  cell: (row) => {
                    // Said only when it isn't a monthly salary.
                    const note =
                      row.payBasis !== "SALARIED"
                        ? PAY_BASIS_PER[row.payBasis]
                        : row.payFrequency && row.payFrequency !== "MONTHLY"
                          ? `Paid ${PAY_FREQUENCY_LABEL(row.payFrequency).toLowerCase()}`
                          : null;
                    return (
                      <>
                        <MoneyCell value={row.baseSalary} currency={otherCurrency(row)} />
                        {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
                      </>
                    );
                  },
                },
                {
                  id: "allowances",
                  header: "Allowances",
                  sortKey: "allowances",
                  defaultOrder: "desc",
                  align: "end",
                  cell: (row) => <MoneyCell value={row.monthlyAllowances} currency={otherCurrency(row)} />,
                },
                {
                  id: "gross",
                  header: "Gross",
                  sortKey: "gross",
                  defaultOrder: "desc",
                  align: "end",
                  cell: (row) => {
                    const taxable = taxableIfDifferent(row);
                    return (
                      <>
                        <MoneyCell value={row.grossPay} currency={otherCurrency(row)} />
                        {taxable != null ? (
                          <span className="block text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                            Taxable {formatMoney(taxable)}
                          </span>
                        ) : null}
                      </>
                    );
                  },
                },
                {
                  id: "month",
                  header: monthName,
                  sortKey: "month",
                  cell: (row) => <span title={row.coverageNote ?? undefined}>{monthCover(row)}</span>,
                },
                {
                  id: "actions",
                  header: <span className="sr-only">Actions</span>,
                  label: "Actions",
                  interactive: true,
                  align: "end",
                  card: "hidden",
                  cell: (row) => {
                    const setupHref = `/payroll/employees/${row.employeeId}`;
                    return (
                      <div className="flex items-center justify-end">
                        <OverflowMenu
                          label={`Actions for ${row.displayName}`}
                          testId={`salary-row-${row.employeeId}`}
                          items={[
                            {
                              key: "payslip",
                              label: "View payslip",
                              href: `${setupHref}/payslip?from=salaries`,
                            },
                            ...(canManage
                              ? [{ key: "setup", label: "Setup", href: setupHref }]
                              : []),
                          ]}
                        />
                      </div>
                    );
                  },
                },
              ]}
              footer={
                mainCurrency && salaryTotals[0] ? (
                  <tr className="bg-[var(--table-head)] font-semibold">
                    <th scope="row" className="py-3 pr-3.5 pl-5 text-left">Total</th>
                    <td />
                    {[salaryTotals[0].baseSalary, salaryTotals[0].monthlyAllowances, salaryTotals[0].grossPay].map((value, index) => (
                      <td key={index} className="px-3.5 py-3"><MoneyAmount value={value} size="sm" align="end" /></td>
                    ))}
                    <td />
                    <td />
                  </tr>
                ) : undefined
              }
            />
          </>
        )}
      </section>
    </>
  );
}
