import { formatMoney } from "@/src/lib/format";
import type { OutstandingRow } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import type { PolicyComplianceRow } from "@/src/modules/signoff/data/get-policy-compliance";
import type { EmployeeFileCompletenessRow } from "@/src/modules/hr/data/get-org-employee-file-completeness";
import type { MonthlyPayrollReportData } from "@/src/modules/payroll/data/get-monthly-payroll-summary";
import type { PayRunPaysheetData } from "@/src/modules/payroll/data/get-pay-run-paysheet";
import type { StatutoryRemittanceReport } from "@/src/modules/payroll/data/get-statutory-remittance";
import type { StatutoryRemittanceKit } from "@/src/modules/payroll/data/get-statutory-remittance-kit";
import type { YearEndEmployeeSummary } from "@/src/modules/payroll/data/get-year-end-payroll-summary";
import type { PayrollReadinessData } from "@/src/modules/payroll/lib/payroll-readiness-types";
import { runKindLabel, formatPayrollPeriodRangeLabel } from "@/src/modules/payroll/lib/payroll-analytics";
import { formatPayslipPeriodLabel } from "@/src/modules/payroll/lib/payslip-preview";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import type {
  AssetOutstandingReturnsReport,
  AssetRegisterReport,
  AssetRegisterReportRow,
  AssetUnassignedReport,
  AssetWarrantyReport,
} from "@/src/modules/reports/data/get-asset-reports";
import type { ContractExpiryReport } from "@/src/modules/reports/data/get-contract-expiry-report";
import type { ContractTypeMixReport } from "@/src/modules/reports/data/get-contract-type-mix-report";
import type { EmployeeNisDetailReport } from "@/src/modules/reports/data/get-employee-nis-detail-report";
import type { HeadcountReport } from "@/src/modules/reports/data/get-headcount-report";
import type { LeaveBalanceRosterReport } from "@/src/modules/reports/data/get-leave-balance-roster";
import type { LeaveRegisterReport } from "@/src/modules/reports/data/get-leave-register-report";
import type { PayRunApprovalLogReport } from "@/src/modules/reports/data/get-pay-run-approval-log";
import type { PaymentExceptionsReport } from "@/src/modules/reports/data/get-payment-exceptions-report";
import type { PayslipDeliveryReport } from "@/src/modules/reports/data/get-payslip-delivery-report";
import type { PriorEmploymentExceptionsReport } from "@/src/modules/reports/data/get-prior-employment-exceptions-report";
import type { StartersLeaversReport } from "@/src/modules/reports/data/get-starters-leavers-report";
import type { ReportExportColumn, ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

function peopleEnumLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function expiryLabel(category: string): string {
  switch (category) {
    case "EXPIRED":
      return "Expired";
    case "WITHIN_30_DAYS":
      return "≤ 30 days";
    case "WITHIN_60_DAYS":
      return "≤ 60 days";
    case "WITHIN_90_DAYS":
      return "≤ 90 days";
    default:
      return category;
  }
}

function paymentExceptionKindLabel(kind: string): string {
  switch (kind) {
    case "ALLOCATION_RETURNED":
      return "Returned";
    case "ALLOCATION_REJECTED":
      return "Rejected";
    case "ALLOCATION_FAILED":
      return "Failed";
    case "PAYMENT_UNRECONCILED":
      return "Unreconciled";
    default:
      return kind;
  }
}

function payslipIssueLabel(issue: string): string {
  switch (issue) {
    case "UNRELEASED":
      return "Unreleased";
    case "EMAIL_PENDING":
      return "Email pending";
    case "EMAIL_FAILED":
      return "Email failed";
    default:
      return issue;
  }
}

function priorEmploymentReasonLabel(reason: string): string {
  switch (reason) {
    case "UNVERIFIED_RECORDS":
      return "Unverified";
    case "INCOMPLETE_PREVIOUS":
      return "Incomplete previous";
    case "UNKNOWN_STATUS_REVIEW":
      return "Unknown status";
    default:
      return reason;
  }
}

function monthlyPayrollScopeLabel(data: MonthlyPayrollReportData): string {
  if (data.scope === "selected") {
    if (data.selectedEmployees.length === 1) {
      const employee = data.selectedEmployees[0]!;
      return `${employee.displayName} (${employee.employeeNumber})`;
    }
    return `${data.selectedEmployees.length} selected employees`;
  }
  if (data.scope === "department") {
    return data.selectedDepartmentName ?? "Department";
  }
  return "All employees";
}

export function buildMonthlyPayrollExportTable(
  data: MonthlyPayrollReportData,
): ReportExportTable {
  const periodLabel =
    data.summary.periodName ??
    formatPayrollPeriodRangeLabel(
      data.period.startPeriodKey,
      data.period.endPeriodKey,
    );
  const scopeLabel = monthlyPayrollScopeLabel(data);
  const register = data.register;
  const currency = register?.currency ?? "TTD";
  const showSlipMeta = register?.mode === "slip";

  const columns: ReportExportColumn[] = [
    ...(showSlipMeta
      ? ([
          { header: "Period", key: "periodName", width: 14 },
          { header: "Run", key: "runNumber", width: 12 },
          { header: "Run type", key: "runKind", width: 12 },
        ] satisfies ReportExportColumn[])
      : []),
    { header: "Emp #", key: "employeeNumber", width: 12 },
    { header: "Employee", key: "employeeName", width: 28 },
    { header: "Department", key: "departmentName", width: 20 },
    { header: "Job title", key: "jobTitle", width: 20 },
    {
      header: "Basic",
      key: "baseSalary",
      kind: "currency",
      currency,
      width: 16,
    },
    {
      header: "Allowances",
      key: "allowancesTotal",
      kind: "currency",
      currency,
      width: 16,
    },
    {
      header: "Gross",
      key: "grossPay",
      kind: "currency",
      currency,
      width: 16,
    },
    { header: "PAYE", key: "paye", kind: "currency", currency, width: 15 },
    {
      header: "NIS (ee)",
      key: "nisEmployee",
      kind: "currency",
      currency,
      width: 15,
    },
    {
      header: "Health",
      key: "healthSurcharge",
      kind: "currency",
      currency,
      width: 15,
    },
    {
      header: "Other ded.",
      key: "otherDeductions",
      kind: "currency",
      currency,
      width: 15,
    },
    {
      header: "Total ded.",
      key: "totalDeductions",
      kind: "currency",
      currency,
      width: 16,
    },
    { header: "Net", key: "netPay", kind: "currency", currency, width: 16 },
    {
      header: "NIS (er)",
      key: "nisEmployer",
      kind: "currency",
      currency,
      width: 15,
    },
    {
      header: "NIS payment",
      key: "nisPayment",
      kind: "currency",
      currency,
      width: 15,
    },
    ...(showSlipMeta
      ? []
      : ([
          {
            header: "Payslips",
            key: "payslipCount",
            kind: "integer",
            width: 10,
          },
        ] satisfies ReportExportColumn[])),
  ];

  const rows = (register?.rows ?? []).map((row) => ({
    periodName: row.periodName ?? "",
    runNumber: row.runNumber ?? "",
    runKind: row.runKind ? runKindLabel(row.runKind) : "",
    employeeNumber: row.employeeNumber,
    employeeName: row.employeeName,
    departmentName: row.departmentName ?? "",
    jobTitle: row.jobTitle ?? "",
    baseSalary: row.baseSalary,
    allowancesTotal: row.allowancesTotal,
    grossPay: row.grossPay,
    paye: row.paye,
    nisEmployee: row.nisEmployee,
    healthSurcharge: row.healthSurcharge,
    otherDeductions: row.otherDeductions,
    totalDeductions: row.totalDeductions,
    netPay: row.netPay,
    nisEmployer: row.nisEmployer,
    nisPayment: row.nisPayment,
    payslipCount: row.payslipCount,
  }));

  return {
    title: "Posted payroll",
    sheetName: "Payroll register",
    groups: {
      periodName: "Pay run",
      employeeNumber: "Employee information",
      baseSalary: "Earnings",
      paye: "Deductions",
      netPay: "Net pay",
      nisEmployer: "NIS payable",
      payslipCount: "Payslips",
    },
    summary: ["grossPay", "totalDeductions", "netPay"],
    emphasis: "netPay",
    metadata: [
      { label: "Scope", value: scopeLabel },
      { label: "Period", value: periodLabel },
      { label: "Currency", value: currency },
      {
        label: "Employees",
        value: String(register?.employeeCount ?? data.summary.employeeCount),
      },
      {
        label: "Payslips",
        value: String(register?.payslipCount ?? data.summary.payslipCount),
      },
      ...(register?.mode === "employee"
        ? [
            {
              label: "Note",
              value:
                "Multi-employee rows are auto-calculated totals for the selected period",
            },
          ]
        : []),
    ],
    columns,
    rows:
      rows.length > 0
        ? rows
        : [{ employeeName: "No posted payments in this period." }],
    // Board fees as their own subtotal (grand total unchanged).
    subtotalRows: register?.subtotals
      ? (
          [
            ["STAFF SUBTOTAL", register.subtotals.staff],
            ["BOARD FEES SUBTOTAL", register.subtotals.board],
          ] as const
        ).map(([label, group]) => ({
          employeeName: label,
          baseSalary: group.totals.baseSalary,
          allowancesTotal: group.totals.allowancesTotal,
          grossPay: group.totals.grossPay,
          paye: group.totals.paye,
          nisEmployee: group.totals.nisEmployee,
          healthSurcharge: group.totals.healthSurcharge,
          otherDeductions: group.totals.otherDeductions,
          totalDeductions: group.totals.totalDeductions,
          netPay: group.totals.netPay,
          nisEmployer: group.totals.nisEmployer,
          nisPayment: group.totals.nisPayment,
          payslipCount: group.payslipCount,
        }))
      : undefined,
    totalsRow:
      register && register.rows.length > 0
        ? {
            employeeName: "TOTAL",
            baseSalary: register.totals.baseSalary,
            allowancesTotal: register.totals.allowancesTotal,
            grossPay: register.totals.grossPay,
            paye: register.totals.paye,
            nisEmployee: register.totals.nisEmployee,
            healthSurcharge: register.totals.healthSurcharge,
            otherDeductions: register.totals.otherDeductions,
            totalDeductions: register.totals.totalDeductions,
            netPay: register.totals.netPay,
            nisEmployer: register.totals.nisEmployer,
            nisPayment: register.totals.nisPayment,
            payslipCount: register.payslipCount,
          }
        : undefined,
  };
}

export function buildStatutoryRemittanceExportTable(
  data: StatutoryRemittanceReport,
): ReportExportTable {
  const periodLabel =
    data.periodName ??
    formatPayslipPeriodLabel(data.selectedPeriodKey) ??
    data.selectedPeriodKey;

  return {
    title: "Statutory remittance",
    sheetName: "Remittance",
    groups: { currency: "Currency", paye: "Amounts to remit", totalRemittance: "Total" },
    emphasis: "totalRemittance",
    emptyMessage: "No posted payslips for this month.",
    metadata: [
      { label: "Period", value: periodLabel },
      { label: "Posted payslips", value: String(data.payslipCount) },
    ],
    columns: [
      { header: "Currency", key: "currency", width: 10 },
      { header: "PAYE", key: "paye", kind: "currency", width: 14 },
      { header: "NIS (employee)", key: "nisEmployee", kind: "currency", width: 14 },
      { header: "NIS (employer)", key: "nisEmployer", kind: "currency", width: 14 },
      { header: "Health surcharge", key: "health", kind: "currency", width: 14 },
      {
        header: "Total remittance",
        key: "totalRemittance",
        kind: "currency",
        width: 16,
      },
    ],
    rows: data.totalsByCurrency.map((total) => ({
      currency: total.currency,
      paye: total.paye,
      nisEmployee: total.nisEmployee,
      nisEmployer: total.nisEmployer,
      health: total.health,
      totalRemittance: total.totalRemittance,
    })),
  };
}

/** Month-end pack: remittance totals sheet + employee NIS detail sheet. */
export function buildStatutoryRemittanceKitExportTables(
  data: StatutoryRemittanceKit,
): ReportExportTable[] {
  const remittanceTable = buildStatutoryRemittanceExportTable(data.remittance);
  remittanceTable.metadata = [
    { label: "Payroll month", value: data.frame.payrollMonthLabel },
    { label: "Remittance cycle", value: data.frame.remittanceCycleLabel },
    ...(remittanceTable.metadata ?? []),
  ];

  return [remittanceTable, buildEmployeeNisDetailExportTable(data.nisDetail)];
}



export function buildYearEndPayrollExportTable(
  year: number,
  rows: YearEndEmployeeSummary[],
): ReportExportTable {
  return {
    title: "Year-end payroll summaries",
    sheetName: "Year-end",
    groups: { employeeNumber: "Employee information", grossPay: "Earnings", paye: "Deductions", netPay: "Net pay" },
    sumColumns: ["grossPay", "paye", "nisEmployee", "healthSurcharge", "totalDeductions", "netPay"],
    summary: ["grossPay", "totalDeductions", "netPay"],
    emphasis: "netPay",
    emptyMessage: "No posted payslips for this year.",
    metadata: [{ label: "Tax year", value: String(year) }],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 22 },
      { header: "Currency", key: "currency", width: 10 },
      { header: "Gross", key: "grossPay", kind: "currency", width: 14 },
      { header: "PAYE", key: "paye", kind: "currency", width: 12 },
      { header: "NIS", key: "nisEmployee", kind: "currency", width: 12 },
      { header: "Health", key: "healthSurcharge", kind: "currency", width: 12 },
      {
        header: "Deductions",
        key: "totalDeductions",
        kind: "currency",
        width: 14,
      },
      { header: "Net", key: "netPay", kind: "currency", width: 14 },
    ],
    rows: rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      currency: row.currency,
      grossPay: row.grossPay,
      paye: row.paye,
      nisEmployee: row.nisEmployee,
      healthSurcharge: row.healthSurcharge,
      totalDeductions: row.totalDeductions,
      netPay: row.netPay,
    })),
  };
}

/** Classic payroll register / paysheet for a single pay run (draft through posted). */
export function buildPayRunPaysheetExportTable(
  data: PayRunPaysheetData,
): ReportExportTable {
  const currency = data.currency;
  return {
    title: `Payroll register — ${data.runNumber}`,
    sheetName: "Paysheet",
    metadata: [
      { label: "Period", value: data.periodName },
      { label: "Period key", value: data.periodKey },
      { label: "Status", value: data.statusLabel },
      { label: "Run kind", value: data.runKind },
      { label: "Currency", value: currency },
      {
        label: "Employees",
        value: `${data.includedCount} included${
          data.excludedCount > 0 ? ` · ${data.excludedCount} excluded` : ""
        }`,
      },
      ...(data.isPreview
        ? [
            {
              label: "Note",
              value: "Preview register — not yet posted",
            },
          ]
        : []),
    ],
    columns: [
      { header: "Emp #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 28 },
      { header: "Department", key: "departmentName", width: 20 },
      { header: "Job title", key: "jobTitle", width: 20 },
      {
        header: "Basic",
        key: "baseSalary",
        kind: "currency",
        currency,
        width: 16,
      },
      {
        header: "Allowances",
        key: "allowancesTotal",
        kind: "currency",
        currency,
        width: 16,
      },
      {
        header: "Gross",
        key: "grossPay",
        kind: "currency",
        currency,
        width: 16,
      },
      { header: "PAYE", key: "paye", kind: "currency", currency, width: 15 },
      {
        header: "NIS (ee)",
        key: "nisEmployee",
        kind: "currency",
        currency,
        width: 15,
      },
      {
        header: "Health",
        key: "healthSurcharge",
        kind: "currency",
        currency,
        width: 15,
      },
      {
        header: "Other ded.",
        key: "otherDeductions",
        kind: "currency",
        currency,
        width: 15,
      },
      {
        header: "Total ded.",
        key: "totalDeductions",
        kind: "currency",
        currency,
        width: 16,
      },
      { header: "Net", key: "netPay", kind: "currency", currency, width: 16 },
      {
        header: "NIS (er)",
        key: "nisEmployer",
        kind: "currency",
        currency,
        width: 15,
      },
      {
        header: "NIS payment",
        key: "nisPayment",
        kind: "currency",
        currency,
        width: 16,
      },
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      departmentName: row.departmentName ?? "",
      jobTitle: row.jobTitle ?? "",
      baseSalary: row.baseSalary,
      allowancesTotal: row.allowancesTotal,
      grossPay: row.grossPay,
      paye: row.paye,
      nisEmployee: row.nisEmployee,
      healthSurcharge: row.healthSurcharge,
      otherDeductions: row.otherDeductions,
      totalDeductions: row.totalDeductions,
      netPay: row.netPay,
      nisEmployer: row.nisEmployer,
      nisPayment: row.nisPayment,
    })),
    totalsRow: {
      employeeNumber: "",
      employeeName: "TOTAL",
      departmentName: "",
      jobTitle: "",
      baseSalary: data.totals.baseSalary,
      allowancesTotal: data.totals.allowancesTotal,
      grossPay: data.totals.grossPay,
      paye: data.totals.paye,
      nisEmployee: data.totals.nisEmployee,
      healthSurcharge: data.totals.healthSurcharge,
      otherDeductions: data.totals.otherDeductions,
      totalDeductions: data.totals.totalDeductions,
      netPay: data.totals.netPay,
      nisEmployer: data.totals.nisEmployer,
      nisPayment: data.totals.nisPayment,
    },
  };
}

export function buildPayrollReadinessExportTable(
  data: PayrollReadinessData,
): ReportExportTable {
  const notReadyRows = data.rows.filter((row) => !row.isReady);

  return {
    title: "Payroll readiness export",
    sheetName: "Readiness",
    groups: { employeeNumber: "Employee information", blockingIssues: "What is missing" },
    emptyMessage: "Everyone is ready for payroll.",
    metadata: [
      { label: "Employees", value: String(data.rows.length) },
      { label: "Ready", value: String(data.readyCount) },
      { label: "Not ready", value: String(data.notReadyCount) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Category", key: "workforceCategoryLabel", width: 14 },
      { header: "Blocking issues", key: "blockingIssues", width: 36 },
      { header: "Warnings", key: "softWarnings", width: 28 },
    ],
    rows: notReadyRows.map((row) => ({
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      workforceCategoryLabel: row.workforceCategoryLabel ?? "",
      blockingIssues: row.blockingIssues.join("; "),
      softWarnings: row.softWarnings.join("; "),
    })),
  };
}

export function buildHeadcountExportTable(
  data: HeadcountReport,
): ReportExportTable {
  return {
    title: "Headcount",
    sheetName: "Headcount",
    groups: { employeeNumber: "Employee information", employmentStatus: "Employment", contractType: "Contract" },
    emptyMessage: "No employees in headcount.",
    metadata: [
      { label: "As of", value: data.asOf },
      { label: "Headcount", value: String(data.summary.total) },
      { label: "Active", value: String(data.summary.active) },
      { label: "On leave", value: String(data.summary.onLeave) },
      { label: "Suspended", value: String(data.summary.suspended) },
      { label: "FTE", value: String(data.summary.fte) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Position", key: "positionTitle", width: 20 },
      { header: "Status", key: "employmentStatus", width: 14 },
      { header: "Category", key: "workforceCategory", width: 14 },
      { header: "Employment type", key: "employmentType", width: 14 },
      { header: "Contract type", key: "contractType", width: 14 },
      { header: "FTE", key: "fte", kind: "number", width: 10 },
      { header: "Hire date", key: "hireDate", kind: "date", width: 12 },
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      positionTitle: row.positionTitle ?? "",
      employmentStatus: peopleEnumLabel(row.employmentStatus),
      workforceCategory: peopleEnumLabel(row.workforceCategory),
      employmentType: peopleEnumLabel(row.employmentType),
      contractType: row.contractType
        ? peopleEnumLabel(row.contractType)
        : "",
      fte: row.fte == null ? "" : Number(row.fte),
      hireDate: row.hireDate,
    })),
  };
}

export function buildStartersLeaversExportTable(
  data: StartersLeaversReport,
): ReportExportTable {
  return {
    title: "Starters & leavers",
    sheetName: "Starters leavers",
    groups: { movement: "Movement", employeeNumber: "Employee information", eventDate: "Dates", employmentStatus: "Employment" },
    emptyMessage: "No starters or leavers in this period.",
    metadata: [
      { label: "From", value: data.dateFrom },
      { label: "To", value: data.dateTo },
      { label: "Starters", value: String(data.summary.starters) },
      { label: "Leavers", value: String(data.summary.leavers) },
      { label: "Net change", value: String(data.summary.net) },
    ],
    columns: [
      { header: "Movement", key: "movement", width: 12 },
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Position", key: "positionTitle", width: 20 },
      { header: "Event date", key: "eventDate", kind: "date", width: 12 },
      { header: "Hire date", key: "hireDate", kind: "date", width: 12 },
      {
        header: "Termination date",
        key: "terminationDate",
        kind: "date",
        width: 14,
      },
      { header: "Status", key: "employmentStatus", width: 14 },
      { header: "Category", key: "workforceCategory", width: 14 },
    ],
    rows: data.rows.map((row) => ({
      movement: row.movement === "STARTER" ? "Starter" : "Leaver",
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      positionTitle: row.positionTitle ?? "",
      eventDate: row.eventDate,
      hireDate: row.hireDate,
      terminationDate: row.terminationDate ?? "",
      employmentStatus: peopleEnumLabel(row.employmentStatus),
      workforceCategory: peopleEnumLabel(row.workforceCategory),
    })),
  };
}

export function buildContractTypeMixExportTable(
  data: ContractTypeMixReport,
): ReportExportTable {
  return {
    title: "Contract type mix",
    sheetName: "Contract mix",
    groups: { employeeNumber: "Employee information", contractType: "Contract" },
    emptyMessage: "No current contracts.",
    metadata: [
      { label: "As of", value: data.asOf },
      { label: "Current contracts", value: String(data.summary.total) },
      { label: "Types in use", value: String(data.summary.typesInUse) },
      { label: "FTE", value: String(data.summary.fte) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Job title", key: "jobTitle", width: 20 },
      { header: "Contract type", key: "contractType", width: 14 },
      { header: "Status", key: "status", width: 16 },
      { header: "Start", key: "startDate", kind: "date", width: 12 },
      { header: "End", key: "endDate", kind: "date", width: 12 },
      { header: "FTE", key: "fte", kind: "number", width: 10 },
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      jobTitle: row.jobTitle,
      contractType: row.contractTypeLabel,
      status: row.status,
      startDate: row.startDate,
      endDate: row.endDate ?? "",
      fte: row.fte == null ? "" : Number(row.fte),
    })),
  };
}

export function buildLeaveBalanceRosterExportTable(
  data: LeaveBalanceRosterReport,
): ReportExportTable {
  return {
    title: "Leave balance roster",
    sheetName: "Leave balances",
    groups: { employeeNumber: "Employee information", leaveTypeCode: "Leave type", cycleStart: "Leave year", entitlement: "Balance in days" },
    emphasis: "availableBalance",
    emptyMessage: "No leave balances.",
    metadata: [
      { label: "Employees", value: String(data.employeeCount) },
      { label: "Balance rows", value: String(data.rows.length) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Leave type", key: "leaveTypeCode", width: 12 },
      { header: "Leave type name", key: "leaveTypeName", width: 18 },
      { header: "Cycle start", key: "cycleStart", kind: "date", width: 12 },
      { header: "Cycle end", key: "cycleEnd", kind: "date", width: 12 },
      { header: "Entitlement", key: "entitlement", kind: "number", width: 12 },
      { header: "Taken", key: "taken", kind: "number", width: 10 },
      { header: "Reserved", key: "reserved", kind: "number", width: 10 },
      { header: "Available", key: "availableBalance", kind: "number", width: 12 },
    ],
    rows: data.rows.map((row) => ({ ...row, departmentName: row.departmentName ?? "" })),
  };
}

export function buildLeaveRegisterExportTable(
  data: LeaveRegisterReport,
): ReportExportTable {
  return {
    title: "Leave register",
    sheetName: "Leave register",
    groups: { requestNumber: "Request", employeeNumber: "Employee information", leaveTypeCode: "Leave type", startDate: "Leave taken", approvedAt: "Approval" },
    sumColumns: ["requestedQuantity"],
    emptyMessage: "No approved leave in this period.",
    metadata: [
      { label: "From", value: data.dateFrom },
      { label: "To", value: data.dateTo },
      { label: "Requests", value: String(data.rows.length) },
    ],
    columns: [
      { header: "Request #", key: "requestNumber", width: 14 },
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Leave type", key: "leaveTypeCode", width: 12 },
      { header: "Leave type name", key: "leaveTypeName", width: 18 },
      { header: "Paid", key: "paidLabel", width: 10 },
      { header: "Start", key: "startDate", kind: "date", width: 12 },
      { header: "End", key: "endDate", kind: "date", width: 12 },
      { header: "Days", key: "requestedQuantity", kind: "number", width: 10 },
      { header: "Approved", key: "approvedAt", kind: "datetime", width: 18 },
    ],
    rows: data.rows.map((row) => ({
      requestNumber: row.requestNumber ?? "",
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      leaveTypeCode: row.leaveTypeCode,
      leaveTypeName: row.leaveTypeName,
      paidLabel: row.isPaid ? "Paid" : "Unpaid",
      startDate: row.startDate,
      endDate: row.endDate,
      requestedQuantity: Number(row.requestedQuantity),
      approvedAt: row.approvedAt ?? "",
    })),
  };
}

export function buildContractExpiryExportTable(
  data: ContractExpiryReport,
): ReportExportTable {
  const windowLabel =
    data.window === "all" ? "All upcoming" : `${data.window} days`;

  return {
    title: "Contract expiry list",
    sheetName: "Contract expiry",
    groups: { employeeNumber: "Employee information", contractNumber: "Contract", baseSalary: "Pay" },
    emptyMessage: "No contracts end in this window.",
    metadata: [
      { label: "Window", value: windowLabel },
      { label: "Contracts", value: String(data.rows.length) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 22 },
      { header: "Position", key: "positionTitle", width: 20 },
      { header: "Contract #", key: "contractNumber", width: 14 },
      { header: "Type", key: "contractType", width: 14 },
      { header: "End date", key: "endDate", kind: "date", width: 12 },
      { header: "Expiry", key: "expiryLabel", width: 14 },
      ...(data.salaryVisible
        ? [
            { header: "Salary", key: "baseSalary", kind: "number" as const, width: 12 },
            { header: "Currency", key: "currency", width: 10 },
          ]
        : []),
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      positionTitle: row.positionTitle,
      contractNumber: row.contractNumber ?? "",
      contractType: row.contractType.replaceAll("_", " "),
      endDate: row.endDate ?? "",
      expiryLabel: expiryLabel(row.expiryCategory),
      ...(data.salaryVisible ? { baseSalary: row.baseSalary === "" ? "Not known yet" : Number(row.baseSalary), currency: row.currency } : {}),
    })),
  };
}

export function buildLifecycleOutstandingExportTable(rows: OutstandingRow[]): ReportExportTable {
  return {
    title: "Outstanding lifecycle requirements",
    sheetName: "Outstanding",
    groups: { employeeNumber: "Employee information", kind: "What is open", who: "Who and when" },
    emptyMessage: "Nothing is outstanding here.",
    metadata: [
      { label: "People", value: String(new Set(rows.map((r) => r.employeeId)).size) },
      { label: "Open items", value: String(rows.length) },
      { label: "Overdue", value: String(rows.filter((r) => r.overdue).length) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "name", width: 24 },
      { header: "Department", key: "department", width: 18 },
      { header: "Stage", key: "stage", width: 16 },
      { header: "Kind", key: "kind", width: 24 },
      { header: "What is open", key: "label", width: 34 },
      { header: "Detail", key: "detail", width: 40 },
      { header: "Who", key: "who", width: 22 },
      { header: "Due", key: "due", kind: "date", width: 12 },
      { header: "Overdue", key: "overdue", width: 10 },
    ],
    rows: rows.map((r) => ({ employeeNumber: r.number, name: r.name, department: r.department, stage: r.stage, kind: r.kind, label: r.label, detail: r.detail, who: r.who, due: r.due ?? "", overdue: r.overdue ? "Yes" : "" })),
  };
}

export function buildPolicyComplianceExportTable(rows: PolicyComplianceRow[]): ReportExportTable {
  return {
    title: "Policy acknowledgements",
    sheetName: "Policies",
    groups: { employeeNumber: "Employee information", policy: "Policy", status: "Acknowledgement" },
    emptyMessage: "Nobody is asked for a policy here.",
    metadata: [
      { label: "Done", value: String(rows.filter((r) => r.state === "signed").length) },
      { label: "Still to do", value: String(rows.filter((r) => r.state !== "signed").length) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "name", width: 24 },
      { header: "Department", key: "department", width: 18 },
      { header: "Policy", key: "policy", width: 30 },
      { header: "What is asked", key: "asked", width: 24 },
      { header: "Version now", key: "version", kind: "integer", width: 10 },
      { header: "Status", key: "status", width: 16 },
      { header: "Finish by", key: "due", kind: "date", width: 12 },
      { header: "Last version done", key: "doneVersion", kind: "integer", width: 12 },
      { header: "Last done on", key: "doneOn", kind: "date", width: 12 },
    ],
    rows: rows.map((r) => ({
      employeeNumber: r.employeeNumber, name: r.name, department: r.department ?? "", policy: r.policy, asked: r.asked, version: r.version,
      status: r.status, due: r.due ?? "", doneVersion: r.doneVersion ?? "", doneOn: r.doneOn?.slice(0, 10) ?? "",
    })),
  };
}

export function buildMissingDocumentsExportTable(
  rows: EmployeeFileCompletenessRow[],
): ReportExportTable {
  return {
    title: "Missing employee documents",
    sheetName: "Missing documents",
    groups: { employeeNumber: "Employee information", completeCount: "Documents" },
    emptyMessage: "No employee has missing documents.",
    metadata: [{ label: "Employees incomplete", value: String(rows.length) }],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Complete", key: "completeCount", kind: "integer", width: 10 },
      { header: "Total", key: "totalCount", kind: "integer", width: 10 },
      { header: "Missing items", key: "missingItems", width: 40 },
    ],
    rows: rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      completeCount: row.completeness.completeCount,
      totalCount: row.completeness.totalCount,
      missingItems: row.completeness.missingLabels.join("; "),
    })),
  };
}

function holderTypeExport(person: { workforceCategory?: string | null } | null): string {
  if (!person) return "";
  return person.workforceCategory === "BOARD" ? "Board" : "Staff";
}

function holderTypeMetadata(holderType: "all" | "staff" | "board") {
  return {
    label: "Holder type",
    value: holderType === "board" ? "Board" : holderType === "staff" ? "Staff" : "All",
  };
}

function assetCustodianExport(row: AssetRegisterReportRow): {
  assigneeNumber: string;
  assigneeName: string;
  holderType: string;
} {
  if (row.assignedEmployee) {
    return {
      assigneeNumber: row.assignedEmployee.employeeNumber,
      assigneeName: employeeDisplayName(row.assignedEmployee),
      holderType: holderTypeExport(row.assignedEmployee),
    };
  }
  if (row.location) {
    return {
      assigneeNumber: row.location.code,
      assigneeName: row.location.name,
      holderType: "",
    };
  }
  return { assigneeNumber: "", assigneeName: "", holderType: "" };
}

const ASSET_REGISTER_COLUMNS: ReportExportColumn[] = [
  { header: "Asset number", key: "assetNumber", width: 16 },
  { header: "Tag", key: "assetTag", width: 14 },
  { header: "Category", key: "category", width: 18 },
  { header: "Type", key: "assetType", width: 14 },
  { header: "Manufacturer", key: "manufacturer", width: 16 },
  { header: "Model", key: "modelName", width: 18 },
  { header: "Serial", key: "serialNumber", width: 22 },
  { header: "Device name", key: "computerName", width: 18 },
  { header: "Status", key: "status", width: 12 },
  { header: "Condition", key: "condition", width: 12 },
  { header: "Assignee #", key: "assigneeNumber", width: 12 },
  { header: "Assignee", key: "assigneeName", width: 22 },
  { header: "Holder type", key: "holderType", width: 12 },
  { header: "Location", key: "location", width: 18 },
  { header: "Warranty ends", key: "warrantyEndsOn", kind: "date", width: 14 },
  { header: "Purchase date", key: "purchaseDate", kind: "date", width: 14 },
];

const ASSET_REGISTER_GROUPS = {
  assetNumber: "Asset",
  status: "Condition",
  assigneeNumber: "Holder",
  warrantyEndsOn: "Dates",
};

function mapAssetRegisterExportRow(row: AssetRegisterReportRow) {
  const custodian = assetCustodianExport(row);
  return {
    assetNumber: row.assetNumber,
    assetTag: row.assetTag ?? "",
    category: labelAssetEnum(row.category),
    assetType: labelAssetEnum(row.assetType),
    manufacturer: row.manufacturer ?? "",
    modelName: row.modelName ?? "",
    serialNumber: row.serialNumber ?? "",
    computerName: row.computerName ?? "",
    status: labelAssetEnum(row.status),
    condition: labelAssetEnum(row.condition),
    assigneeNumber: custodian.assigneeNumber,
    assigneeName: custodian.assigneeName,
    holderType: custodian.holderType,
    location: row.location?.name ?? "",
    warrantyEndsOn: row.warrantyEndsOn ?? "",
    purchaseDate: row.purchaseDate ?? "",
  };
}

export function buildAssetRegisterExportTable(
  data: AssetRegisterReport,
): ReportExportTable {
  const metadata: Array<{ label: string; value: string }> = [
    { label: "Assets", value: String(data.rows.length) },
    holderTypeMetadata(data.holderType),
  ];
  if (data.category) {
    metadata.push({
      label: "Category",
      value: labelAssetEnum(data.category),
    });
  }
  if (data.groupBy !== "none") {
    metadata.push({ label: "Grouped by", value: data.groupBy });
  }

  return {
    title: "Asset register",
    sheetName: "Asset register",
    groups: ASSET_REGISTER_GROUPS,
    emptyMessage: "No assets match these filters.",
    metadata,
    columns: ASSET_REGISTER_COLUMNS,
    rows: data.rows.map(mapAssetRegisterExportRow),
  };
}

export function buildAssetUnassignedExportTable(
  data: AssetUnassignedReport,
): ReportExportTable {
  return {
    title: "Unassigned assets",
    sheetName: "Unassigned",
    groups: ASSET_REGISTER_GROUPS,
    emptyMessage: "Every asset is assigned.",
    metadata: [{ label: "Unassigned", value: String(data.rows.length) }],
    columns: ASSET_REGISTER_COLUMNS,
    rows: data.rows.map(mapAssetRegisterExportRow),
  };
}

export function buildAssetWarrantyExportTable(
  data: AssetWarrantyReport,
): ReportExportTable {
  const windowLabel =
    data.window === "all"
      ? "All with warranty"
      : data.window === "expired"
        ? "Expired"
        : `${data.window} days`;

  return {
    title: "Warranty expiration",
    sheetName: "Warranty",
    groups: { assetNumber: "Asset", assigneeNumber: "Holder", warrantyEndsOn: "Warranty" },
    emptyMessage: "No warranties in this window.",
    metadata: [
      { label: "Window", value: windowLabel },
      { label: "Assets", value: String(data.rows.length) },
      holderTypeMetadata(data.holderType),
    ],
    columns: [
      { header: "Asset number", key: "assetNumber", width: 16 },
      { header: "Tag", key: "assetTag", width: 14 },
      { header: "Category", key: "category", width: 18 },
      { header: "Type", key: "assetType", width: 14 },
      { header: "Serial", key: "serialNumber", width: 22 },
      { header: "Status", key: "status", width: 12 },
      { header: "Assignee #", key: "assigneeNumber", width: 12 },
      { header: "Assignee", key: "assigneeName", width: 22 },
      { header: "Holder type", key: "holderType", width: 12 },
      { header: "Location", key: "location", width: 18 },
      {
        header: "Warranty ends",
        key: "warrantyEndsOn",
        kind: "date",
        width: 14,
      },
      { header: "Expiry", key: "expiryLabel", width: 14 },
    ],
    rows: data.rows.map((row) => {
      const custodian = assetCustodianExport(row);
      return {
        assetNumber: row.assetNumber,
        assetTag: row.assetTag ?? "",
        category: labelAssetEnum(row.category),
        assetType: labelAssetEnum(row.assetType),
        serialNumber: row.serialNumber ?? "",
        status: labelAssetEnum(row.status),
        assigneeNumber: custodian.assigneeNumber,
        assigneeName: custodian.assigneeName,
        holderType: custodian.holderType,
        location: row.location?.name ?? "",
        warrantyEndsOn: row.warrantyEndsOn ?? "",
        expiryLabel: expiryLabel(row.expiryCategory),
      };
    }),
  };
}

export function buildAssetOutstandingReturnsExportTable(
  data: AssetOutstandingReturnsReport,
): ReportExportTable {
  return {
    title: "Outstanding returns",
    sheetName: "Outstanding returns",
    groups: { assetNumber: "Asset", assignmentType: "Holder", assignedAt: "Return" },
    emptyMessage: "Nothing is waiting to be returned.",
    metadata: [
      { label: "Outstanding", value: String(data.summary.total) },
      { label: "Overdue", value: String(data.summary.overdue) },
      { label: "Board term flags", value: String(data.summary.boardFlagged) },
      holderTypeMetadata(data.holderType),
    ],
    columns: [
      { header: "Asset number", key: "assetNumber", width: 16 },
      { header: "Tag", key: "assetTag", width: 14 },
      { header: "Category", key: "category", width: 18 },
      { header: "Type", key: "assetType", width: 14 },
      { header: "Assignment type", key: "assignmentType", width: 14 },
      { header: "Custodian #", key: "custodianNumber", width: 12 },
      { header: "Custodian", key: "custodianName", width: 22 },
      { header: "Holder type", key: "holderType", width: 12 },
      { header: "Board flag", key: "boardFlag", width: 26 },
      { header: "Assigned at", key: "assignedAt", kind: "datetime", width: 18 },
      {
        header: "Expected return",
        key: "expectedReturnAt",
        kind: "datetime",
        width: 18,
      },
      { header: "Status", key: "returnStatus", width: 14 },
      {
        header: "Days overdue",
        key: "daysOverdue",
        kind: "integer",
        width: 12,
      },
    ],
    rows: data.rows.map((row) => ({
      assetNumber: row.assetNumber,
      assetTag: row.assetTag ?? "",
      category: labelAssetEnum(row.category),
      assetType: labelAssetEnum(row.assetType),
      assignmentType: labelAssetEnum(row.assignmentType),
      custodianNumber:
        row.employee?.employeeNumber ?? row.location?.code ?? "",
      custodianName: row.employee
        ? employeeDisplayName(row.employee)
        : (row.location?.name ?? ""),
      holderType: holderTypeExport(row.employee),
      boardFlag: row.boardFlag ?? "",
      assignedAt: row.assignedAt,
      expectedReturnAt: row.expectedReturnAt ?? "",
      returnStatus: row.isOverdue
        ? "Overdue"
        : row.expectedReturnAt
          ? "Due"
          : row.assignmentType === "LOAN"
            ? "Open loan"
            : "Open",
      daysOverdue: row.daysOverdue ?? "",
    })),
  };
}

export function buildEmployeeNisDetailExportTable(
  data: EmployeeNisDetailReport,
): ReportExportTable {
  return {
    title: "Employee NIS detail",
    sheetName: "NIS detail",
    groups: { employeeNumber: "Employee information", nisNumber: "NIS details", nisEmployee: "Contributions", runNumber: "Pay run" },
    sumColumns: ["insurableEarnings", "nisEmployee", "nisEmployer"],
    summary: ["nisEmployee", "nisEmployer"],
    emptyMessage: "No posted payslips for this month.",
    metadata: [
      { label: "Period", value: data.periodName },
      { label: "Rows", value: String(data.rows.length) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "NIS #", key: "nisNumber", width: 14 },
      {
        header: "Insurable earnings",
        key: "insurableEarnings",
        kind: "currency",
        width: 16,
      },
      { header: "Class", key: "nisClass", width: 10 },
      { header: "Weeks", key: "contributionWeeks", kind: "integer", width: 8 },
      { header: "EE NIS", key: "nisEmployee", kind: "currency", width: 12 },
      { header: "ER NIS", key: "nisEmployer", kind: "currency", width: 12 },
      { header: "Run", key: "runNumber", width: 12 },
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      departmentName: row.departmentName ?? "",
      nisNumber: row.nisNumber ?? "",
      insurableEarnings: row.insurableEarnings,
      nisClass: row.nisClass ?? "",
      contributionWeeks: row.contributionWeeks ?? "",
      nisEmployee: row.nisEmployee,
      nisEmployer: row.nisEmployer,
      runNumber: row.runNumber,
    })),
  };
}

export function buildPriorEmploymentExceptionsExportTable(
  data: PriorEmploymentExceptionsReport,
): ReportExportTable {
  return {
    title: "Prior-employment verification exceptions",
    sheetName: "Prior employment",
    groups: { employeeNumber: "Employee information", verifiedCount: "Previous employment records" },
    emptyMessage: "No exceptions for this year.",
    metadata: [
      { label: "Tax year", value: String(data.taxYear) },
      { label: "Exceptions", value: String(data.rows.length) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "displayName", width: 22 },
      { header: "Department", key: "departmentName", width: 18 },
      { header: "Verified", key: "verifiedCount", kind: "integer", width: 10 },
      { header: "Records", key: "recordCount", kind: "integer", width: 10 },
      { header: "Exceptions", key: "reasons", width: 20 },
      { header: "Detail", key: "detail", width: 36 },
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      verifiedCount: row.verifiedCount,
      recordCount: row.recordCount,
      reasons: row.reasons.map(priorEmploymentReasonLabel).join(", "),
      detail: row.detail,
    })),
  };
}

export function buildPaymentExceptionsExportTable(
  data: PaymentExceptionsReport,
): ReportExportTable {
  return {
    title: "Payment exceptions",
    sheetName: "Payment exceptions",
    groups: { kindLabel: "Exception", employeeNumber: "Employee information", runNumber: "Payment", returnReason: "What happened" },
    emphasis: "amount",
    emptyMessage: "No payment exceptions.",
    metadata: [{ label: "Exceptions", value: String(data.rows.length) }],
    columns: [
      { header: "Kind", key: "kindLabel", width: 14 },
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 22 },
      { header: "Run", key: "runNumber", width: 12 },
      { header: "Bank", key: "bankName", width: 18 },
      { header: "Account", key: "accountMasked", width: 16 },
      { header: "Amount", key: "amount", kind: "currency", width: 14 },
      { header: "Currency", key: "currency", width: 10 },
      { header: "Reason", key: "returnReason", width: 24 },
      { header: "When", key: "occurredAt", kind: "datetime", width: 18 },
    ],
    rows: data.rows.map((row) => ({
      kindLabel: paymentExceptionKindLabel(row.kind),
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      runNumber: row.runNumber,
      bankName: row.bankName ?? "",
      accountMasked: row.accountMasked ?? "",
      amount: Number(row.amount),
      currency: row.currency,
      returnReason: row.returnReason ?? "",
      occurredAt: row.occurredAt ?? "",
    })),
  };
}

export function buildPayslipDeliveryExportTable(
  data: PayslipDeliveryReport,
): ReportExportTable {
  return {
    title: "Payslip delivery status",
    sheetName: "Payslip delivery",
    groups: { employeeNumber: "Employee information", periodKey: "Pay run", issueLabel: "Delivery" },
    emptyMessage: "Every payslip has been released and delivered.",
    metadata: [
      { label: "Unreleased", value: String(data.summary.unreleased) },
      { label: "Email pending", value: String(data.summary.emailPending) },
      { label: "Email failed", value: String(data.summary.emailFailed) },
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", width: 12 },
      { header: "Employee", key: "employeeName", width: 22 },
      { header: "Period", key: "periodKey", width: 12 },
      { header: "Run", key: "runNumber", width: 12 },
      { header: "Issue", key: "issueLabel", width: 14 },
      { header: "Email status", key: "emailDeliveryStatus", width: 14 },
      { header: "Posted", key: "postedAt", kind: "datetime", width: 18 },
    ],
    rows: data.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      periodKey: row.periodKey,
      runNumber: row.runNumber,
      issueLabel: payslipIssueLabel(row.issue),
      emailDeliveryStatus: row.emailDeliveryStatus ?? "",
      postedAt: row.postedAt ?? "",
    })),
  };
}

export function buildPayRunApprovalLogExportTable(
  data: PayRunApprovalLogReport,
): ReportExportTable {
  return {
    title: "Pay run approval log",
    sheetName: "Approval log",
    groups: { runNumber: "Pay run", totalGrossLabel: "Totals", createdAt: "Created", approvedAt: "Approved", postedAt: "Posted" },
    emptyMessage: "No pay runs in this period.",
    metadata: [
      { label: "From", value: data.dateFrom },
      { label: "To", value: data.dateTo },
      { label: "Pay runs", value: String(data.rows.length) },
    ],
    columns: [
      { header: "Run", key: "runNumber", width: 12 },
      { header: "Run type", key: "runKind", width: 12 },
      { header: "Period", key: "periodName", width: 16 },
      { header: "Period key", key: "periodKey", width: 12 },
      { header: "Status", key: "status", width: 12 },
      { header: "Employees", key: "employeeCount", kind: "integer", width: 10 },
      {
        header: "Gross",
        key: "totalGrossLabel",
        width: 16,
        excel: { key: "totalGross", kind: "currency" },
      },
      {
        header: "Net",
        key: "totalNetLabel",
        width: 16,
        excel: { key: "totalNet", kind: "currency" },
      },
      { header: "Created", key: "createdAt", kind: "datetime", width: 18 },
      { header: "Created by", key: "createdByName", width: 18 },
      { header: "Approved", key: "approvedAt", kind: "datetime", width: 18 },
      { header: "Approved by", key: "approvedByName", width: 18 },
      { header: "Posted", key: "postedAt", kind: "datetime", width: 18 },
      { header: "Posted by", key: "postedByName", width: 18 },
    ],
    rows: data.rows.map((row) => ({
      runNumber: row.runNumber,
      runKind: runKindLabel(row.runKind as "REGULAR" | "CORRECTION" | "OFF_CYCLE"),
      periodName: row.periodName,
      periodKey: row.periodKey,
      status: row.status,
      employeeCount: row.employeeCount,
      totalGross: Number(row.totalGross),
      totalNet: Number(row.totalNet),
      totalGrossLabel: formatMoney(row.totalGross, { currency: row.currency }),
      totalNetLabel: formatMoney(row.totalNet, { currency: row.currency }),
      approvedAt: row.approvedAt ?? "",
      createdAt: row.createdAt,
      createdByName: row.createdByName ?? "",
      approvedByName: row.approvedByName ?? "",
      postedAt: row.postedAt ?? "",
      postedByName: row.postedByName ?? "",
    })),
  };
}

export function buildAuditEventsExportTable(input: {
  headers: string[];
  rows: string[][];
}): ReportExportTable {
  const keys = input.headers.map((header, index) => `col${index}`);

  return {
    title: "Audit trail export",
    sheetName: "Audit events",
    groups: { col0: "Event", col1: "User", col3: "Activity", col8: "Source" },
    emptyMessage: "No events match these filters.",
    columns: input.headers.map((header, index) => ({
      header,
      key: keys[index]!,
      width: index === 7 ? 40 : 16,
      kind:
        index === 0
          ? "datetime"
          : "text",
    })),
    rows: input.rows.map((row) =>
      Object.fromEntries(keys.map((key, index) => [key, row[index] ?? ""])),
    ),
  };
}
