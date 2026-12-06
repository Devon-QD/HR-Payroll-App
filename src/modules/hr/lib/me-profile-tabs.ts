import type { LucideIcon } from "lucide-react";
import {
  CalendarDays,
  ClipboardCheck,
  FileSignature,
  FileText,
  FolderOpen,
  History,
  Package,
  UserRound,
  UsersRound,
  Wallet,
} from "lucide-react";

import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";

export type MeProfileTabId =
  | "profile"
  | "team"
  | "job-description"
  | "leave"
  | "appraisals"
  | "documents"
  | "contracts"
  | "assets"
  | "payslips"
  | "history";

export type MeProfileTab = {
  id: MeProfileTabId;
  href: string;
  label: string;
  icon: LucideIcon;
  anyOf: readonly string[];
  requiresEmployeeFile?: boolean;
  /** Hide unless the signed-in employee has reporting-line reports. */
  requiresDirectReports?: boolean;
  /** Hide until HR has started an appraisal for this employee. */
  requiresAppraisals?: boolean;
  /** Place in More overflow instead of the primary strip. */
  more?: boolean;
  /** Board members are payroll-only: hide HR-only tabs. */
  hideForBoard?: boolean;
};

/**
 * My Profile tabs, one strip: Overview … History, then Appraisals (only once
 * HR has started one) and Job description, always last. No gratuity tab:
 * gratuity stays with HR and payroll.
 */
export const meProfileTabs: readonly MeProfileTab[] = [
  {
    id: "profile",
    href: "/me",
    label: "Overview",
    icon: UserRound,
    anyOf: ["people.profile.view_own"],
  },
  {
    id: "team",
    href: "/me/team",
    label: "Team",
    icon: UsersRound,
    anyOf: ["people.profile.view_own"],
    requiresDirectReports: true,
  },
  {
    id: "leave",
    href: "/me/leave",
    label: "Leave",
    icon: CalendarDays,
    anyOf: ["leave.request"],
    requiresEmployeeFile: true,
  },
  {
    id: "documents",
    href: "/me/documents",
    label: "Employee file",
    icon: FolderOpen,
    anyOf: ["people.profile.view_own"],
    requiresEmployeeFile: true,
  },
  {
    id: "contracts",
    href: "/me/contracts",
    label: "Contracts",
    icon: FileSignature,
    anyOf: ["people.profile.view_own"],
  },
  {
    id: "assets",
    href: "/me/assets",
    label: "Assets",
    icon: Package,
    anyOf: ["people.profile.view_own"],
    requiresEmployeeFile: true,
  },
  {
    id: "payslips",
    href: "/me/payslips",
    // Payslips and expense claims together (switch inside the tab).
    label: "Pay",
    icon: Wallet,
    anyOf: ["people.profile.view_own"],
  },
  {
    id: "history",
    href: "/me/history",
    label: "History",
    icon: History,
    anyOf: ["people.profile.view_own"],
    hideForBoard: true,
  },
  {
    id: "appraisals",
    href: "/me/appraisals",
    label: "Appraisals",
    icon: ClipboardCheck,
    anyOf: ["people.profile.view_own"],
    requiresEmployeeFile: true,
    requiresAppraisals: true,
  },
  {
    id: "job-description",
    href: "/me/job-description",
    label: "Job description",
    icon: FileText,
    anyOf: ["people.profile.view_own"],
    requiresEmployeeFile: true,
  },
];

export type MeProfileTabModel = {
  primary: MeProfileTab[];
  more: MeProfileTab[];
};

export function filterMeProfileTabs(
  tabs: readonly MeProfileTab[],
  options: {
    canAny: (...permissions: string[]) => boolean;
    workforceCategory?: string | null;
    /** When false, hide the Assets tab (module off). */
    assetsEnabled?: boolean;
    /** When false, hide the Team tab (no reporting-line reports). */
    hasDirectReports?: boolean;
    /** When false, hide Appraisals (HR has not started one). */
    hasAppraisals?: boolean;
  },
): MeProfileTabModel {
  const hasEmployeeFile = requiresEmployeeFile(options.workforceCategory);

  const visible = tabs.filter((tab) => {
    if (!options.canAny(...tab.anyOf)) {
      return false;
    }
    if (tab.requiresEmployeeFile && !hasEmployeeFile) {
      return false;
    }
    if (tab.hideForBoard && options.workforceCategory === "BOARD") {
      return false;
    }
    if (tab.requiresDirectReports && !options.hasDirectReports) {
      return false;
    }
    if (tab.requiresAppraisals && !options.hasAppraisals) {
      return false;
    }
    if (tab.id === "assets" && options.assetsEnabled === false) {
      return false;
    }
    return true;
  });

  // Board members are paid fees only and never claim expenses.
  const labelled = visible.map((tab) =>
    tab.id === "payslips" && options.workforceCategory === "BOARD" ? { ...tab, label: "Payslips" } : tab,
  );

  return {
    primary: labelled.filter((tab) => !tab.more),
    more: labelled.filter((tab) => tab.more),
  };
}

export function isMeProfileTabActive(pathname: string, href: string): boolean {
  if (href === "/me") {
    return pathname === "/me";
  }
  if (href === "/me/documents") {
    return (
      pathname === "/me/documents" ||
      pathname.startsWith("/me/documents/") ||
      pathname === "/me/qualifications" ||
      pathname.startsWith("/me/qualifications/")
    );
  }
  if (href === "/me/payslips") {
    return (
      pathname === "/me/payslips" ||
      pathname.startsWith("/me/payslips/") ||
      pathname === "/me/payslip" ||
      pathname.startsWith("/me/payslip/") ||
      pathname === "/me/expenses" ||
      pathname.startsWith("/me/expenses/") ||
      pathname === "/me/td4"
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
