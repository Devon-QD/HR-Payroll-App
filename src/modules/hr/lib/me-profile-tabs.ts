import type { LucideIcon } from "lucide-react";
import {
  CalendarDays,
  FileSignature,
  FileText,
  FolderOpen,
  Gift,
  Package,
  UserRound,
  Wallet,
} from "lucide-react";

import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";

export type MeProfileTabId =
  | "profile"
  | "job-description"
  | "leave"
  | "documents"
  | "contracts"
  | "gratuity"
  | "assets"
  | "payslips";

export type MeProfileTab = {
  id: MeProfileTabId;
  href: string;
  label: string;
  icon: LucideIcon;
  anyOf: readonly string[];
  requiresEmployeeFile?: boolean;
};

/**
 * Primary My Profile body tabs (header stays fixed; body swaps by route).
 */
export const meProfileTabs: readonly MeProfileTab[] = [
  {
    id: "profile",
    href: "/me",
    label: "Profile",
    icon: UserRound,
    anyOf: ["people.profile.view_own"],
  },
  {
    id: "job-description",
    href: "/me/job-description",
    label: "Job description",
    icon: FileText,
    anyOf: ["people.profile.view_own"],
    requiresEmployeeFile: true,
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
    label: "Documents",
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
    id: "gratuity",
    href: "/me/gratuity",
    label: "Gratuity",
    icon: Gift,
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
    label: "Payslips",
    icon: Wallet,
    anyOf: ["people.profile.view_own"],
  },
];

export function filterMeProfileTabs(
  tabs: readonly MeProfileTab[],
  options: {
    canAny: (...permissions: string[]) => boolean;
    workforceCategory?: string | null;
    /** When false, hide the Assets tab (module off). */
    assetsEnabled?: boolean;
  },
): MeProfileTab[] {
  const hasEmployeeFile = requiresEmployeeFile(options.workforceCategory);

  return tabs.filter((tab) => {
    if (!options.canAny(...tab.anyOf)) {
      return false;
    }
    if (tab.requiresEmployeeFile && !hasEmployeeFile) {
      return false;
    }
    if (tab.id === "assets" && options.assetsEnabled === false) {
      return false;
    }
    return true;
  });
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
      pathname.startsWith("/me/payslip/")
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
