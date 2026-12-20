/**
 * Excel and CSV tables for the sick leave register and its reports, in the
 * shared report style. The page, the download and the print view all use
 * these, so they always show the same rows.
 */

import type { ReportExportMetadataLine, ReportExportTable } from "@/src/modules/reports/lib/report-export-table";
import type { SickLeavePayRow, SickLeaveSummary, SickRegisterRow } from "@/src/modules/hr/lib/sick-register";

export const SICK_CASE_STATUS_LABELS: Record<SickRegisterRow["status"], string> = {
  OPEN: "Open",
  UNDER_REVIEW: "Under review",
  CLOSED: "Closed",
};

export function buildSickRegisterExportTable(rows: readonly SickRegisterRow[], metadata: ReportExportMetadataLine[]): ReportExportTable {
  return {
    title: "Sick leave cases",
    sheetName: "Cases",
    metadata,
    columns: [
      { header: "Case", key: "caseNumber", width: 16 },
      { header: "Employee", key: "employeeName", width: 24 },
      { header: "Employee number", key: "employeeNumber", width: 14 },
      { header: "Department", key: "departmentName", width: 20 },
      { header: "Policy", key: "policyName", width: 20 },
      { header: "Status", key: "status", width: 12 },
      { header: "Since", key: "firstDay", kind: "date", width: 12 },
      { header: "Last sick day", key: "lastDay", kind: "date", width: 12 },
      { header: "Ordinary days", key: "ordinaryDays", kind: "number", width: 12 },
      { header: "Extended days", key: "extendedDays", kind: "number", width: 12 },
      { header: "Not decided", key: "undecidedDays", kind: "number", width: 12 },
      { header: "Pay class now", key: "payClassNow", width: 18 },
      { header: "Next", key: "next", width: 22 },
      { header: "Due", key: "nextDue", kind: "date", width: 12 },
    ],
    rows: rows.map((r) => ({
      caseNumber: r.caseNumber,
      employeeName: r.employeeName,
      employeeNumber: r.employeeNumber,
      departmentName: r.departmentName ?? "",
      policyName: r.policyName,
      status: SICK_CASE_STATUS_LABELS[r.status],
      firstDay: r.firstDay,
      lastDay: r.lastDay,
      ordinaryDays: r.ordinaryDays,
      extendedDays: r.extendedDays,
      undecidedDays: r.undecidedDays,
      payClassNow: r.payClassNow?.name ?? "",
      next: r.next?.label ?? "",
      nextDue: r.next?.dueOn ?? null,
    })),
    sumColumns: ["ordinaryDays", "extendedDays", "undecidedDays"],
    rowAccents: rows.map((r) => r.payClassNow?.colour ?? null),
    emptyMessage: "No sick leave cases match.",
  };
}

const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00.000Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export function buildSickLeaveSummaryTables(summary: SickLeaveSummary, metadata: ReportExportMetadataLine[]): ReportExportTable[] {
  return [
    {
      title: "Sick leave by department",
      sheetName: "By department",
      metadata,
      columns: [
        { header: "Department", key: "name", width: 24 },
        { header: "People", key: "people", kind: "integer", width: 10 },
        { header: "Cases", key: "cases", kind: "integer", width: 10 },
        { header: "Ordinary days", key: "ordinaryDays", kind: "number", width: 14 },
        { header: "Extended days", key: "extendedDays", kind: "number", width: 14 },
        { header: "Not decided", key: "undecidedDays", kind: "number", width: 12 },
        { header: "On extended leave today", key: "extendedToday", kind: "integer", width: 14 },
      ],
      rows: summary.byDepartment,
      totalsRow: {
        name: "Total",
        people: summary.people,
        cases: summary.cases,
        ordinaryDays: summary.ordinaryDays,
        extendedDays: summary.extendedDays,
        undecidedDays: summary.undecidedDays,
        extendedToday: summary.extendedToday,
      },
      emptyMessage: "No sick leave in these dates.",
    },
    {
      title: "Ordinary and extended days by month",
      sheetName: "By month",
      metadata,
      columns: [
        { header: "Month", key: "label", width: 18 },
        { header: "Ordinary days", key: "ordinaryDays", kind: "number", width: 14 },
        { header: "Extended days", key: "extendedDays", kind: "number", width: 14 },
      ],
      rows: summary.byMonth.map((m) => ({ ...m, label: monthLabel(m.month) })),
      sumColumns: ["ordinaryDays", "extendedDays"],
      emptyMessage: "No sick leave in these dates.",
    },
    {
      title: "Extended days by pay class",
      sheetName: "By pay class",
      metadata,
      columns: [
        { header: "Pay class", key: "name", width: 24 },
        { header: "Days", key: "days", kind: "number", width: 12 },
      ],
      rows: summary.byPayClass.map((c) => ({ name: c.name, days: c.days })),
      rowAccents: summary.byPayClass.map((c) => c.colour),
      sumColumns: ["days"],
      emptyMessage: "No extended sick days in these dates.",
    },
  ];
}

export function buildSickLeavePayExportTable(rows: readonly SickLeavePayRow[], metadata: ReportExportMetadataLine[]): ReportExportTable {
  return {
    title: "Sick leave pay",
    sheetName: "Sick leave pay",
    metadata,
    columns: [
      { header: "Case", key: "caseNumber", width: 16 },
      { header: "Employee", key: "employeeName", width: 24 },
      { header: "Employee number", key: "employeeNumber", width: 14 },
      { header: "Department", key: "departmentName", width: 20 },
      { header: "Status", key: "status", width: 12 },
      { header: "Days held, not decided", key: "undecidedDays", kind: "number", width: 14 },
      { header: "Held on posted payslips", key: "heldSoFar", kind: "currency", width: 16 },
      { header: "Next payslip settles", key: "toSettle", kind: "currency", width: 16 },
      { header: "NIS claims to confirm", key: "nisToConfirm", kind: "integer", width: 12 },
      { header: "NIS estimated", key: "nisEstimated", kind: "currency", width: 14 },
      { header: "NIS to take off", key: "nisToDeduct", kind: "currency", width: 14 },
    ],
    rows: rows.map((r) => ({ ...r, departmentName: r.departmentName ?? "", status: SICK_CASE_STATUS_LABELS[r.status] })),
    sumColumns: ["undecidedDays", "heldSoFar", "toSettle", "nisToConfirm", "nisEstimated", "nisToDeduct"],
    emphasis: "toSettle",
    emptyMessage: "No sick leave case has anything for pay to do.",
  };
}
