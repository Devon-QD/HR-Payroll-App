import type { PayrollJournalReport } from "@/src/modules/payroll/data/get-payroll-journal";
import type { Td4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import type { ReportSection } from "@/src/modules/registry/data/report-view";
import type { Insights } from "@/src/modules/reports/data/get-insights";
import {
  insightHeadlines,
  keyFigures,
  type FigureFormat,
} from "@/src/modules/reports/lib/insights-story";
import type { OrganisationOverview } from "@/src/modules/reports/data/get-organisation-overview";
import { isoDateInTimeZone } from "@/src/lib/today";
import type {
  ReportExportColumn,
  ReportExportMetadataLine,
  ReportExportTable,
} from "@/src/modules/reports/lib/report-export-table";

const monthName = (key: string) =>
  new Date(`${key}-01T12:00:00.000Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** A label and a figure per row, with a total. */
function breakdown(input: {
  title: string;
  sheetName: string;
  label: string;
  figure: string;
  kind: "integer" | "number" | "currency";
  rows: Array<{ label: string; value: number }>;
  /** What the figures cover: a period, or the day they were taken. */
  covers: ReportExportMetadataLine;
  emptyMessage: string;
}): ReportExportTable {
  return {
    title: input.title,
    sheetName: input.sheetName,
    metadata: [input.covers],
    columns: [
      { header: input.label, key: "label", width: 40 },
      { header: input.figure, key: "value", kind: input.kind, width: 18 },
    ],
    sumColumns: ["value"],
    emptyMessage: input.emptyMessage,
    rows: input.rows,
  };
}

const FIGURE_UNIT: Record<FigureFormat, string> = {
  count: "people",
  percent: "%",
  money: "TTD",
  days: "days",
  years: "years",
};

/**
 * Insights as a workbook: the key figures beside a year earlier first, then
 * one sheet per chart on the page. Only what the viewer may see.
 */
export function buildInsightsExportTables(view: {
  current: Insights;
  previous: Insights | null;
}): ReportExportTable[] {
  const data = view.current;
  const { months, people, leave, payroll, expenses } = data;
  const period = `${monthName(months[0]!)} to ${monthName(months[months.length - 1]!)}`;
  const today = isoDateInTimeZone(new Date());
  const figures = keyFigures(data, view.previous);
  const headlines = insightHeadlines(data, view.previous);

  const keyFiguresTable: ReportExportTable = {
    title: "People and payroll insights",
    sheetName: "Key figures",
    metadata: [
      { label: "Period", value: period },
      ...(view.previous
        ? [{ label: "Compared with", value: `${monthName(view.previous.months[0]!)} to ${monthName(view.previous.months[view.previous.months.length - 1]!)}` }]
        : []),
      { label: "Staff only", value: "Board members are not counted" },
    ],
    columns: [
      { header: "Measure", key: "measure", width: 28 },
      { header: "This period", key: "value", kind: "number", plainWhole: true, width: 14 },
      { header: "A year earlier", key: "previous", kind: "number", plainWhole: true, width: 14 },
      { header: "Change", key: "change", kind: "number", plainWhole: true, width: 12 },
      { header: "Unit", key: "unit", width: 8 },
      { header: "How it is worked out", key: "definition", width: 52 },
    ],
    emphasis: "value",
    rows: [
      ...figures.map((figure) => ({
        measure: figure.label,
        value: figure.value == null ? null : figure.value,
        previous: figure.previous,
        change:
          figure.value == null || figure.previous == null
            ? null
            : Math.round((figure.value - figure.previous) * 100) / 100,
        unit: FIGURE_UNIT[figure.format],
        definition: figure.definition,
      })),
      ...headlines.map((line, index) => ({
        measure: index === 0 ? "What stands out" : "",
        definition: line.text,
      })),
    ],
  };

  const trends: ReportExportTable = {
    title: "Monthly trends",
    sheetName: "Monthly trends",
    metadata: [
      { label: "Period", value: period },
      { label: "Headcount at period end", value: String(people.headcountNow) },
      { label: "Turnover", value: `${people.turnoverPercent}%` },
      { label: "Staff only", value: "Board members are not counted" },
    ],
    groups: {
      month: "Month",
      headcount: "People",
      leaveDays: "Leave",
      ...(payroll ? { gross: "Payroll" } : {}),
      ...(expenses ? { expenses: "Expenses" } : {}),
    },
    columns: [
      { header: "Month", key: "month", width: 18 },
      { header: "Headcount at month end", key: "headcount", kind: "integer" },
      { header: "Starters", key: "starters", kind: "integer" },
      { header: "Leavers", key: "leavers", kind: "integer" },
      { header: "Leave days taken", key: "leaveDays", kind: "number" },
      ...(payroll
        ? ([
            { header: "Gross", key: "gross", kind: "currency" },
            { header: "Net", key: "net", kind: "currency" },
          ] satisfies ReportExportColumn[])
        : []),
      ...(expenses
        ? ([{ header: "Expenses paid", key: "expenses", kind: "currency" }] satisfies ReportExportColumn[])
        : []),
    ],
    // Headcount is a level, not something to add up.
    sumColumns: ["starters", "leavers", "leaveDays", "gross", "net", "expenses"],
    rows: months.map((month, index) => ({
      month: monthName(month),
      headcount: people.headcountByMonth[index],
      starters: people.startersByMonth[index],
      leavers: people.leaversByMonth[index],
      leaveDays: leave.daysByMonth[index],
      gross: payroll?.grossByMonth[index],
      net: payroll?.netByMonth[index],
      expenses: expenses?.paidByMonth[index],
    })),
  };

  return [
    keyFiguresTable,
    trends,
    breakdown({
      title: "Staff by department",
      sheetName: "Staff by department",
      label: "Department",
      figure: "Staff",
      kind: "integer",
      rows: people.byDepartment.map(({ label, value }) => ({ label, value })),
      covers: { label: "As of", value: today },
      emptyMessage: "No staff yet.",
    }),
    breakdown({
      title: "Leave by type",
      sheetName: "Leave by type",
      label: "Leave type",
      figure: "Days taken",
      kind: "number",
      rows: leave.byType,
      covers: { label: "Period", value: period },
      emptyMessage: "No leave taken yet.",
    }),
    ...(payroll
      ? [
          breakdown({
            title: "Gross pay by department",
            sheetName: "Gross pay by department",
            label: "Department",
            figure: "Gross pay",
            kind: "currency",
            rows: payroll.byDepartment,
            covers: { label: "Period", value: period },
            emptyMessage: "No posted pay runs yet.",
          }),
        ]
      : []),
    ...(expenses
      ? [
          breakdown({
            title: "Expenses by category",
            sheetName: "Expenses by category",
            label: "Category",
            figure: "Paid",
            kind: "currency",
            rows: expenses.byCategory,
            covers: { label: "Period", value: period },
            emptyMessage: "No expense claims paid yet.",
          }),
        ]
      : []),
    {
      title: "Ending soon",
      sheetName: "Ending soon",
      metadata: [
        { label: "As of", value: today },
        { label: "Covers", value: "contracts in 90 days, probations in 60" },
      ],
      columns: [
        { header: "Employee", key: "employeeName", width: 28 },
        { header: "Detail", key: "detail", width: 36 },
        { header: "Ending", key: "kind", width: 16 },
        { header: "Date", key: "date", kind: "date" },
      ],
      emptyMessage: "No contracts end in the next 90 days and no probations in the next 60.",
      rows: data.endingSoon.map((item) => ({
        employeeName: item.name,
        detail: item.detail,
        kind: item.kind,
        date: item.date,
      })),
    },
  ];
}

/** Board pack figures: totals only, never individual pay. */
export function buildOverviewExportTables(data: OrganisationOverview): ReportExportTable[] {
  const asOf = { label: "As of", value: isoDateInTimeZone(new Date(data.asOf)) };
  const { people, payroll, assets, service } = data;
  const measures: Array<[section: string, measure: string, figure: number, note?: string]> = [
    ["People", "Staff", people.headcount, "Active and on leave, Board excluded"],
    ["People", "Started this year", people.startersThisYear],
    ["People", "Left this year", people.leaversThisYear],
    ["People", "On leave today", people.onLeaveToday],
    ["People", "Leave days taken", people.leaveDaysThisYear, "This year"],
    ["People", "Contracts ending", people.contractsEnding90, "Next 90 days"],
    ["Service", "Open help requests", service.openHelpRequests],
    ...(assets
      ? ([
          ["Assets", "In the register", assets.total],
          ["Assets", "Assigned", assets.assigned],
          ["Assets", "In repair", assets.inRepair],
          ["Assets", "Overdue loans", assets.overdueLoans],
          ["Assets", "Purchase value", assets.value, "TTD"],
        ] as Array<[string, string, number, string?]>)
      : []),
  ];

  return [
    {
      title: "Organisation overview",
      sheetName: "Overview",
      metadata: [asOf, { label: "Use", value: "Board pack, totals only" }],
      columns: [
        { header: "Area", key: "section", width: 18 },
        { header: "Measure", key: "measure", width: 32 },
        { header: "Figure", key: "figure", kind: "number", width: 18, plainWhole: true },
        { header: "Note", key: "note", width: 36 },
      ],
      emphasis: "figure",
      rows: measures.map(([section, measure, figure, note]) => ({
        section,
        measure,
        figure,
        note: note ?? "",
      })),
    },
    {
      title: "Staff by department",
      sheetName: "Staff by department",
      metadata: [asOf],
      columns: [
        { header: "Department", key: "name", width: 40 },
        { header: "Staff", key: "count", kind: "integer", width: 18 },
      ],
      sumColumns: ["count"],
      emptyMessage: "No staff yet.",
      rows: people.byDepartment.map(({ label, value }) => ({ label, value })),
    },
    ...(payroll
      ? [
          {
            title: "Payroll by month",
            sheetName: "Payroll by month",
            metadata: [asOf, { label: "Covers", value: "posted regular runs, latest 12 months" }],
            groups: { period: "Month", gross: "Earnings", paye: "Deductions", net: "Net pay" },
            columns: [
              { header: "Month", key: "period", width: 20 },
              { header: "Payees", key: "payees", kind: "integer" },
              { header: "Gross", key: "gross", kind: "currency" },
              { header: "PAYE", key: "paye", kind: "currency" },
              { header: "NIS (ee)", key: "nis", kind: "currency" },
              { header: "Health", key: "healthSurcharge", kind: "currency" },
              { header: "Net", key: "net", kind: "currency" },
            ],
            sumColumns: ["gross", "paye", "nis", "healthSurcharge", "net"],
            summary: ["gross", "net"],
            emphasis: "net",
            emptyMessage: "No posted pay runs yet.",
            rows: payroll,
          } satisfies ReportExportTable,
        ]
      : []),
  ];
}

/** One sheet per currency, as on the page. */
export function buildJournalExportTables(data: PayrollJournalReport): ReportExportTable[] {
  return data.journals.map((journal) => ({
    title: "Payroll journal",
    sheetName: data.journals.length > 1 ? `Journal ${journal.currency}` : "Journal",
    metadata: [
      { label: "Period", value: data.title },
      { label: "Journal", value: data.journalNumber },
      { label: "Date", value: data.date },
      { label: "Payslips", value: String(journal.payslipCount) },
      { label: "Currency", value: journal.currency },
    ],
    groups: { accountCode: "Account", memo: "Entry", debit: "Amounts" },
    columns: [
      { header: "Account", key: "accountCode", width: 12 },
      { header: "Account name", key: "accountName", width: 32 },
      ...(data.settings.splitByDepartment
        ? [{ header: "Cost centre", key: "costCentre", width: 18 }]
        : []),
      { header: "Memo", key: "memo", width: 36 },
      { header: "Debit", key: "debit", kind: "currency", currency: journal.currency },
      { header: "Credit", key: "credit", kind: "currency", currency: journal.currency },
    ],
    summary: ["debit", "credit"],
    // A line is one side or the other; the empty side stays blank.
    rows: journal.lines.map((line) => ({
      accountCode: line.accountCode,
      accountName: line.accountName,
      costCentre: line.costCentre,
      memo: line.memo,
      debit: line.debit || null,
      credit: line.credit || null,
    })),
    totalsRow: { debit: journal.totalDebit, credit: journal.totalCredit },
  }));
}

/** For checking, not for filing: e-Tax takes only its own upload file. */
export function buildTd4ExportTable(data: Td4AnnualReturn): ReportExportTable {
  const money = (header: string, key: string): ReportExportColumn => ({
    header,
    key,
    kind: "currency",
    width: 14,
  });
  return {
    title: "TD4 annual return",
    sheetName: `TD4 ${data.year}`,
    metadata: [
      { label: "Tax year", value: String(data.year) },
      { label: "Employees", value: String(data.records.length) },
      { label: "Employer BIR no.", value: data.employer.birNumber || "not set" },
      { label: "Due", value: data.dueDate },
      { label: "Use", value: "for checking; upload the e-Tax file to file the return" },
    ],
    previewLabel: data.ready || data.records.length === 0 ? undefined : "NOT READY TO FILE — CHECKS OUTSTANDING",
    groups: {
      employeeNumber: "Employee information",
      remuneration: "Earnings",
      nisDeducted: "Deductions",
    },
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 24 },
      { header: "BIR #", key: "employeeBirNumber", width: 14 },
      { header: "NIS #", key: "employeeNisNumber", width: 14 },
      { header: "TD4 type", key: "td4Type", width: 12 },
      { header: "Weeks employed", key: "weeksEmployed", kind: "integer" },
      money("Remuneration", "remuneration"),
      money("Travel allowance", "travelAllowance"),
      money("Other allowance", "otherAllowance"),
      money("Gross earnings", "grossEarnings"),
      money("NIS deducted", "nisDeducted"),
      money("Income tax", "incomeTax"),
      { header: "Health surcharge weeks", key: "healthSurchargeWeeks", kind: "integer" },
      money("Health surcharge", "healthSurchargeAmount"),
    ],
    sumColumns: [
      "remuneration",
      "travelAllowance",
      "otherAllowance",
      "grossEarnings",
      "nisDeducted",
      "incomeTax",
      "healthSurchargeAmount",
    ],
    summary: ["grossEarnings", "incomeTax"],
    emphasis: "grossEarnings",
    emptyMessage: "No posted payslips for this year.",
    rows: data.records.map((record) => ({
      employeeNumber: record.employeeNumber,
      employeeName: record.employeeName,
      employeeBirNumber: record.employeeBirNumber,
      employeeNisNumber: record.employeeNisNumber,
      td4Type: record.td4Type,
      weeksEmployed: record.weeksEmployed,
      remuneration: record.remuneration,
      travelAllowance: record.travelAllowance,
      otherAllowance: record.otherAllowance,
      grossEarnings: record.grossEarnings,
      nisDeducted: record.nisDeducted,
      incomeTax: record.incomeTax,
      healthSurchargeWeeks: record.healthSurchargeWeeks,
      healthSurchargeAmount: record.healthSurchargeAmount,
    })),
  };
}

export function buildRegistryExportTable(
  sections: ReportSection[],
  from: string,
  to: string,
): ReportExportTable {
  return {
    title: "Registry report",
    metadata: [
      { label: "From", value: from },
      { label: "To", value: to },
      { label: "Covers", value: "the references you can see" },
    ],
    columns: [
      { header: "Section", key: "section", width: 32 },
      { header: "Item", key: "item", width: 40 },
      { header: "Count", key: "count", kind: "integer", width: 14 },
    ],
    emphasis: "count",
    emptyMessage: "Nothing recorded in this period.",
    rows: sections.flatMap((section) =>
      section.rows.map((row) => ({ section: section.title, item: row.label, count: row.value })),
    ),
  };
}
