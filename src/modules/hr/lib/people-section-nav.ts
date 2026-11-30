import type { LucideIcon } from "lucide-react";
import { ClipboardList, Network, Users } from "lucide-react";

import type { PeopleSectionMenuHref } from "@/src/modules/hr/lib/people-section-notification-counts";

export type PeopleSectionNavChild = {
  title: string;
  /** Menu destination — may be a Settings hub anchor for config. */
  href: PeopleSectionMenuHref | "/settings#leave";
  description: string;
  anyOf: readonly string[];
};

export type PeopleSectionNavItem = {
  title: string;
  href: PeopleSectionMenuHref;
  description: string;
  icon: LucideIcon;
  anyOf: readonly string[];
  children?: readonly PeopleSectionNavChild[];
};

/**
 * People section destinations used for header icons.
 * The directory overflow menu only links to Leave. Organization is opened
 * from Settings.
 */
export const peopleSectionNavItems: readonly PeopleSectionNavItem[] = [
  {
    title: "People",
    href: "/people",
    description: "Employee directory and profiles",
    icon: Users,
    anyOf: ["people.directory.view", "people.manage"],
  },
  {
    title: "Leave",
    href: "/people/leave",
    description: "Review and manage leave requests",
    icon: ClipboardList,
    anyOf: ["leave.manage", "leave.approve", "people.directory.view"],
    children: [
      {
        title: "Balances",
        href: "/people/leave/balances",
        description: "Employee leave balance overview",
        anyOf: ["leave.manage", "people.manage", "leave.approve"],
      },
      {
        title: "Who’s Out",
        href: "/people/leave/calendar",
        description: "Month and week team leave calendar",
        anyOf: [
          "leave.manage",
          "leave.approve",
          "people.directory.view",
          "leave.request",
        ],
      },
      {
        title: "Configure leave",
        href: "/settings#leave",
        description: "Types, holidays, and approval settings",
        anyOf: ["leave.manage"],
      },
    ],
  },
  {
    title: "Organization",
    href: "/people/structure",
    description: "Departments, positions, and chart",
    icon: Network,
    anyOf: ["people.directory.view", "people.manage"],
    children: [
      {
        title: "Job descriptions",
        href: "/people/structure/job-descriptions",
        description: "Upload and attach the job description catalog",
        anyOf: ["people.manage"],
      },
    ],
  },
];

const LEAVE_CHILD_SEGMENTS = new Set([
  "holidays",
  "balances",
  "workflow",
  "types",
]);

function isLeaveSectionPath(pathname: string): boolean {
  return pathname === "/people/leave" || pathname.startsWith("/people/leave/");
}

function isLeaveRequestsPath(pathname: string): boolean {
  if (pathname === "/people/leave") {
    return true;
  }
  if (!pathname.startsWith("/people/leave/")) {
    return false;
  }
  const firstSegment = pathname.slice("/people/leave/".length).split("/")[0];
  return !LEAVE_CHILD_SEGMENTS.has(firstSegment ?? "");
}

export function isPeopleSectionActive(
  pathname: string,
  href: PeopleSectionMenuHref | "/settings#leave",
  opts?: { treatLeaveParentAsSection?: boolean },
): boolean {
  if (href === "/settings#leave") {
    return (
      pathname.startsWith("/people/leave/types") ||
      pathname.startsWith("/people/leave/holidays") ||
      pathname.startsWith("/people/leave/workflow") ||
      pathname === "/settings"
    );
  }
  if (href === "/people") {
    return pathname === "/people" || pathname.startsWith("/people/employees");
  }
  if (href === "/people/lifecycle") {
    return pathname.startsWith("/people/lifecycle");
  }
  if (href === "/people/structure") {
    return pathname.startsWith("/people/structure");
  }
  if (href === "/people/documents") {
    return pathname.startsWith("/people/documents");
  }
  if (href === "/people/team") {
    return (
      pathname === "/people/team" ||
      pathname.startsWith("/people/team/") ||
      pathname === "/me/team" ||
      pathname.startsWith("/me/team/")
    );
  }
  if (href === "/people/team-documents") {
    return pathname.startsWith("/people/team-documents");
  }
  if (href === "/people/leave") {
    if (opts?.treatLeaveParentAsSection) {
      return isLeaveSectionPath(pathname);
    }
    return isLeaveRequestsPath(pathname);
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Icon for the People section that owns this path (Leave children → Leave). */
export function resolvePeopleSectionIcon(
  pathname: string,
): LucideIcon | null {
  for (const item of peopleSectionNavItems) {
    if (
      isPeopleSectionActive(pathname, item.href, {
        treatLeaveParentAsSection: true,
      })
    ) {
      return item.icon;
    }
  }
  return null;
}
