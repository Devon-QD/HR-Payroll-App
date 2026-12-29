import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  BookOpenCheck,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  FileClock,
  FileWarning,
  HeartPulse,
  Landmark,
  ListChecks,
  Hourglass,
  LineChart,
  Package,
  PackageOpen,
  Palmtree,
  PieChart,
  Receipt,
  ScrollText,
  Send,
  ShieldCheck,
  ShieldAlert,
  Undo2,
  UserMinus,
  Users,
  Wallet,
} from "lucide-react";

import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { ASSETS_VIEW_CAPABILITIES } from "@/src/modules/assets/data/require-assets-access";
import {
  PAYROLL_PRIOR_EMPLOYMENT_VERIFY_CAPABILITIES,
} from "@/src/modules/payroll/data/require-payroll-access";

import { REPORT_CATEGORY_LABELS, type ReportCategoryId } from "@/src/modules/reports/lib/report-category";

export { REPORT_CATEGORY_LABELS, type ReportCategoryId };

export type ReportDefinition = {
  id: string;
  title: string;
  description: string;
  href: string;
  category: ReportCategoryId;
  icon: LucideIcon;
  /** Any of these permissions grants access (plus reports.view). */
  permissions: readonly string[];
};

export const REPORT_DEFINITIONS: ReportDefinition[] = [
  {
    id: "monthly-payroll",
    title: "Posted payroll",
    description:
      "Org totals and employee payment history from posted payslips — all employees, selected people, or a department over any month range.",
    href: "/reports/payroll/monthly",
    category: "payroll",
    icon: CalendarRange,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "td4-annual-return",
    title: "TD4 and annual return",
    description:
      "Year-end PAYE filing: the TD4 file for e-Tax, a mail-merge file for IRD's TD4 template, employee statements and the TD4 Summary totals, with checks for missing BIR numbers and addresses. Due 28 February.",
    href: "/reports/payroll/td4",
    category: "payroll",
    icon: CalendarDays,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "sick-leave-pay",
    title: "Sick leave pay",
    description:
      "Extended sick days held with no pay until decided, what the next regular payslip settles, and NIS sickness benefit still to confirm or take off.",
    href: "/reports/payroll/sick-leave-pay",
    category: "payroll",
    icon: HeartPulse,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "nis-monthly-return",
    title: "NIS monthly return (NI 184 / NI 187)",
    description:
      "NIBTT contribution schedule and summary for a month: NI numbers, new starters and leavers, weekly and total contributions, head counts. Due by the 15th of the next month.",
    href: "/reports/payroll/nis-return",
    category: "payroll",
    icon: Landmark,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "payroll-journal",
    title: "Payroll journal (accounting export)",
    description:
      "Balanced double-entry journal for a month or pay run using your chart of accounts, optionally split by department, ready to import into QuickBooks Online, Xero or any accounting system.",
    href: "/reports/payroll/journal",
    category: "payroll",
    icon: BookOpenCheck,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "statutory-remittance-kit",
    title: "Month-end remittance kit",
    description:
      "TT filing pack for a payroll month — PAYE, NIS EE/ER, Health Surcharge totals plus employee NIS detail (print/export).",
    href: "/reports/payroll/remittance-kit",
    category: "payroll",
    icon: Landmark,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "statutory-remittance",
    title: "Statutory remittance",
    description:
      "PAYE, NIS (employee + employer), and Health Surcharge totals for a month — summed from posted payslips. Prefer the remittance kit for month-end filing.",
    href: "/reports/payroll/remittance",
    category: "payroll",
    icon: Landmark,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "year-end",
    title: "Year-end summaries",
    description:
      "Annual gross, PAYE, NIS, Health Surcharge, deductions, and net totals for TD4 preparation.",
    href: "/reports/payroll/year-end",
    category: "payroll",
    icon: CalendarDays,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "payroll-readiness",
    title: "Payroll readiness export",
    description:
      "Org-wide list of employees who cannot be paid and why — blocking issues from payroll readiness checks.",
    href: "/reports/payroll/readiness",
    category: "payroll",
    icon: Wallet,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "employee-nis-detail",
    title: "Employee NIS detail (monthly)",
    description:
      "Per employee for a selected month: NIS number, insurable earnings, class, contribution weeks, and EE/ER amounts from posted payslips. Included in the remittance kit.",
    href: "/reports/payroll/nis-detail",
    category: "payroll",
    icon: Receipt,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "prior-employment-exceptions",
    title: "Prior-employment verification exceptions",
    description:
      "Employees with unverified or missing prior-employer YTD for the current tax year.",
    href: "/reports/payroll/prior-employment-exceptions",
    category: "payroll",
    icon: AlertTriangle,
    permissions: PAYROLL_PRIOR_EMPLOYMENT_VERIFY_CAPABILITIES,
  },
  {
    id: "payment-exceptions",
    title: "Payment exceptions",
    description:
      "Failed, returned, or rejected bank payment allocations and unreconciled payment rows.",
    href: "/reports/payroll/payment-exceptions",
    category: "payroll",
    icon: AlertTriangle,
    permissions: ["payroll.manage"],
  },
  {
    id: "payslip-delivery",
    title: "Payslip delivery status",
    description:
      "Posted payslips that are unreleased, unsent, or failed email delivery after release.",
    href: "/reports/payroll/payslip-delivery",
    category: "payroll",
    icon: Send,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "pay-run-approval-log",
    title: "Pay run approval log",
    description:
      "Pay runs approved or posted in a period — reviewer, dates, employee count, and totals.",
    href: "/reports/payroll/pay-run-approval-log",
    category: "payroll",
    icon: ScrollText,
    permissions: PAYROLL_VIEW_CAPABILITIES,
  },
  {
    id: "headcount",
    title: "Headcount",
    description:
      "Current workforce snapshot by department, status, and category — with FTE from current contracts.",
    href: "/reports/people/headcount",
    category: "people",
    icon: Users,
    permissions: ["people.manage", "people.directory.view"],
  },
  {
    id: "starters-leavers",
    title: "Starters & leavers",
    description:
      "Employees who joined or left in a date range — starters, leavers, and net change.",
    href: "/reports/people/starters-leavers",
    category: "people",
    icon: UserMinus,
    permissions: ["people.manage", "people.directory.view"],
  },
  {
    id: "contract-type-mix",
    title: "Contract type mix",
    description:
      "Distribution of current employment contracts by type — permanent, fixed-term, temporary, and more.",
    href: "/reports/people/contract-type-mix",
    category: "people",
    icon: PieChart,
    permissions: ["contracts.view", "contracts.manage", "people.manage"],
  },
  {
    id: "leave-balances",
    title: "Leave balance roster",
    description:
      "Org-wide leave balances by type for all active employees on current contracts.",
    href: "/reports/people/leave-balances",
    category: "people",
    icon: Palmtree,
    permissions: ["leave.manage", "people.manage", "leave.approve"],
  },
  {
    id: "leave-register",
    title: "Leave register",
    description:
      "One person or everyone: days used in a contract year or any dates, balances left, month-by-month charts and how often leave is taken.",
    href: "/reports/people/leave-register",
    category: "people",
    icon: ListChecks,
    permissions: ["leave.manage", "people.manage", "leave.approve"],
  },
  {
    id: "sick-leave",
    title: "Sick leave",
    description:
      "Ordinary and extended sick days by department, month and pay class, what is not decided yet and who is on extended sick leave today. No medical detail.",
    href: "/reports/people/sick-leave",
    category: "people",
    icon: HeartPulse,
    permissions: ["leave.manage"],
  },
  {
    id: "contract-expiry",
    title: "Contract expiry list",
    description:
      "Current employment contracts with end dates — filter by 30, 60, 90 days, or all upcoming.",
    href: "/reports/people/contract-expiry",
    category: "people",
    icon: CalendarDays,
    permissions: ["contracts.view", "contracts.manage", "people.manage"],
  },
  {
    id: "missing-documents",
    title: "Missing employee documents",
    description:
      "Org-wide employee file checklist gaps — incomplete required documents.",
    href: "/reports/people/missing-documents",
    category: "people",
    icon: FileWarning,
    permissions: ["people.manage"],
  },
  {
    id: "lifecycle-outstanding",
    title: "Outstanding lifecycle requirements",
    description:
      "What is still open for people who are joining, working, changing jobs or leaving.",
    href: "/reports/people/lifecycle",
    category: "people",
    icon: FileWarning,
    permissions: ["people.manage"],
  },
  {
    id: "policy-compliance",
    title: "Policy acknowledgements",
    description:
      "Who has read, signed or acknowledged each policy, and who still has to.",
    href: "/reports/people/policies",
    category: "people",
    icon: FileWarning,
    permissions: ["people.manage"],
  },
  {
    id: "asset-register",
    title: "Asset register",
    description:
      "Full asset register — filter and group by category, location, or employee.",
    href: "/reports/assets/register",
    category: "assets",
    icon: Package,
    permissions: ASSETS_VIEW_CAPABILITIES,
  },
  {
    id: "asset-unassigned",
    title: "Unassigned assets",
    description:
      "Available pool assets with no current custodian — ready to assign.",
    href: "/reports/assets/unassigned",
    category: "assets",
    icon: PackageOpen,
    permissions: ASSETS_VIEW_CAPABILITIES,
  },
  {
    id: "asset-warranty",
    title: "Warranty expiration",
    description:
      "Assets with warranty end dates — filter by 30, 60, 90 days, expired, or all.",
    href: "/reports/assets/warranty",
    category: "assets",
    icon: ShieldAlert,
    permissions: ASSETS_VIEW_CAPABILITIES,
  },
  {
    id: "asset-outstanding-returns",
    title: "Outstanding returns",
    description:
      "Open loans and timed custody with expected return dates — overdue and due soon.",
    href: "/reports/assets/outstanding-returns",
    category: "assets",
    icon: Undo2,
    permissions: ASSETS_VIEW_CAPABILITIES,
  },
  {
    id: "resource-insights",
    title: "Assets and stock insights",
    description:
      "Trends with charts: assets in service and in use, spending and maintenance, stock given out, requests and what needs restocking, against a year earlier.",
    href: "/reports/insights/resources",
    category: "assets",
    icon: LineChart,
    permissions: [...ASSETS_VIEW_CAPABILITIES, "inventory.view"],
  },
  {
    id: "resource-spending",
    title: "Resource spending",
    description:
      "What each asset cost in a period: purchase, maintenance and consumables. All time gives the cost of ownership.",
    href: "/reports/assets/spending",
    category: "assets",
    icon: Wallet,
    permissions: ASSETS_VIEW_CAPABILITIES,
  },
  {
    id: "asset-lifetimes",
    title: "How long things last",
    description:
      "How long each kind of asset is used before it is retired, why, which department changes them fastest, and which are likely to need replacing next.",
    href: "/reports/assets/lifetimes",
    category: "assets",
    icon: Hourglass,
    permissions: ASSETS_VIEW_CAPABILITIES,
  },
  {
    id: "stock-consumption",
    title: "Stock consumption",
    description:
      "Stock given out in a period, with charts: month by month, which colour, department, person and machine uses most, how often each item goes and how long the stock on hand lasts. Filter by kind of stock, such as toner.",
    href: "/reports/assets/consumption",
    category: "assets",
    icon: PackageOpen,
    permissions: ["inventory.view"],
  },
  {
    id: "audit-export",
    title: "Audit trail export",
    description:
      "Filterable audit event log with CSV download for compliance review.",
    href: "/administration/audit",
    category: "administration",
    icon: FileClock,
    permissions: ["administration.view"],
  },
];

export function canAccessReport(
  capabilities: UserCapabilities,
  permissions: readonly string[],
): boolean {
  return capabilities.canAny("reports.view", ...permissions);
}

export function filterReportsForCapabilities(
  capabilities: UserCapabilities,
): ReportDefinition[] {
  return REPORT_DEFINITIONS.filter((report) =>
    canAccessReport(capabilities, report.permissions),
  );
}

export function reportsByCategory(
  reports: ReportDefinition[],
): Record<ReportCategoryId, ReportDefinition[]> {
  const grouped: Record<ReportCategoryId, ReportDefinition[]> = {
    payroll: [],
    people: [],
    assets: [],
    administration: [],
  };

  for (const report of reports) {
    grouped[report.category].push(report);
  }

  return grouped;
}

export function findReportDefinition(id: string): ReportDefinition | undefined {
  return REPORT_DEFINITIONS.find((report) => report.id === id);
}

/** Icons used by the hub header only. */
export const REPORTS_HUB_ICON = ClipboardList;
export const REPORTS_HUB_ADMIN_ICON = ShieldCheck;
