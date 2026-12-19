import type { LucideIcon } from "lucide-react";
import {
  BookMarked,
  Briefcase,
  ClipboardCheck,
  ClipboardList,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Package,
  Scale,
  Settings,
  Users,
  Wallet,
  UserRound,
} from "lucide-react";

import { SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";

/**
 * Every permission that opens at least one report (plus reports.view).
 * Literal here so the client nav does not import server report modules.
 */
export const REPORTS_NAV_PERMISSIONS = [
  "reports.view",
  "administration.view",
  "assets.view",
  "assets.manage",
  "inventory.view",
  "contracts.view",
  "contracts.manage",
  "leave.approve",
  "leave.manage",
  "payroll.manage",
  "payroll.prior_employment.verify",
  "payroll.setup",
  "payroll.view",
  "people.directory.view",
  "people.manage",
] as const;

export type NavSectionId = "platform" | "people" | "finance" | "organisation";

/** Sidebar count shown beside an item (from /api/nav-counts). */
export type NavBadge = "inbox" | "messages" | "helpRequests" | "helpDesk" | "announcements" | "signOff";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  module?: "core" | "hr" | "payroll" | "admin" | "assets";
  /** Permission codes that grant access to this item. Empty = authenticated only. */
  anyOf?: string[];
  /**
   * Path prefix used for sidebar active state when `href` points at a
   * nested default route.
   */
  matchPrefix?: string;
  /**
   * Extra path prefixes that also belong to this item (sidebar active state
   * and breadcrumb root), e.g. Settings → legacy /administration routes.
   */
  alsoMatchPrefixes?: string[];
  /** Live count shown beside the item (polled by the sidebar). */
  badge?: NavBadge;
  /**
   * Shown only while this organisation feature is on (the sidebar asks the
   * server; the command palette leaves such items out).
   */
  feature?: "messages" | "registry";
  /** Not offered to Board members (payroll-only; e.g. the help desk). */
  hideForBoard?: boolean;
};

/** Every path prefix owned by a nav item, primary prefix first. */
export function navItemPrefixes(item: NavItem): string[] {
  return [item.matchPrefix ?? item.href, ...(item.alsoMatchPrefixes ?? [])];
}

/** Prefix of `item` that owns `pathname`, or null. Root `/` never matches. */
export function matchNavItemPrefix(
  item: NavItem,
  pathname: string,
): string | null {
  if (item.href === "/") {
    return null;
  }

  return (
    navItemPrefixes(item).find(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    ) ?? null
  );
}

export type NavSection = {
  id: NavSectionId;
  label: string;
  showLabel: boolean;
  items: NavItem[];
};

/**
 * Sidebar navigation is declared once here so Core owns the chrome
 * while modules only contribute routes as they come online.
 *
 * Leave and Documents live under People (hamburger), not as sidebar tabs.
 */
export const navigationConfig: NavSection[] = [
  {
    id: "platform",
    label: "Home",
    showLabel: false,
    items: [
      {
        title: "Dashboard",
        href: "/",
        icon: LayoutDashboard,
        module: "core",
      },
      {
        // Direct messages and help requests (and, for desk staff, the desk
        // queue) in one place. Hidden when the person has neither (Board).
        title: "Messages",
        href: "/messages",
        icon: MessageSquare,
        module: "core",
        badge: "messages",
        feature: "messages",
        hideForBoard: true,
      },
      {
        title: "Announcements",
        href: "/announcements",
        icon: Megaphone,
        module: "core",
        badge: "announcements",
      },
      {
        title: "My Profile",
        href: "/me",
        icon: UserRound,
        anyOf: ["people.profile.view_own"],
      },
    ],
  },
  {
    id: "people",
    label: "People",
    showLabel: true,
    items: [
      {
        title: "People",
        href: "/people",
        icon: Users,
        module: "hr",
        anyOf: ["people.directory.view", "people.manage"],
      },
      {
        title: "Contracts",
        href: "/contracts",
        icon: Briefcase,
        module: "hr",
        // Same as requireContractViewAccess.
        anyOf: ["contracts.view", "contracts.manage", "people.manage"],
      },
      {
        // Confidential disciplinary and grievance cases (HR officers with
        // case access). Staff raise grievances from New → Raise a grievance.
        title: "Cases",
        href: "/cases",
        icon: Scale,
        anyOf: ["cases.manage"],
        hideForBoard: true,
      },
      {
        // Round appraisals: the viewer's own, the ones they supervise or
        // approve, and (HR) rounds, templates and the report.
        title: "Appraisals",
        href: "/appraisals",
        icon: ClipboardCheck,
        module: "hr",
        anyOf: ["people.profile.view_own", "people.manage"],
        hideForBoard: true,
      },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    showLabel: true,
    items: [
      {
        title: "Payroll",
        href: "/payroll",
        icon: Wallet,
        module: "payroll",
        anyOf: ["payroll.view", "payroll.setup", "payroll.manage"],
      },
      {
        title: "Resources",
        href: "/assets",
        icon: Package,
        module: "assets",
        // assets.scoped_view: client-only marker for users whose asset access
        // comes from scoped grants (see getScopedAssetNavPermissions).
        // inventory.view: stock without the asset register.
        anyOf: ["assets.view", "assets.manage", "assets.scoped_view", "inventory.view"],
      },
      {
        title: "Reports",
        href: "/reports",
        icon: ClipboardList,
        module: "core",
        // The hub opens for anyone allowed at least one report
        // (canAccessReport); kept equal by navigation.config.test.ts.
        anyOf: [...REPORTS_NAV_PERMISSIONS],
      },
    ],
  },
  {
    id: "organisation",
    label: "Organisation",
    showLabel: true,
    items: [
      {
        // Administrative Registry: official references for any matter.
        // Shown only while the organisation has it switched on; the title
        // is the organisation's own name for it (Settings → Registry).
        title: "Registry",
        href: "/registry",
        icon: BookMarked,
        module: "core",
        anyOf: ["registry.generate", "registry.view_department", "registry.view", "registry.manage"],
        feature: "registry",
      },
      {
        title: "Settings",
        href: "/settings",
        alsoMatchPrefixes: ["/administration"],
        icon: Settings,
        module: "admin",
        anyOf: [...SETTINGS_ACCESS_PERMISSIONS],
      },
    ],
  },
];

export function filterNavigationForCapabilities(
  canAny: (...permissions: string[]) => boolean,
  options: { isBoard?: boolean } = {},
): NavSection[] {
  return navigationConfig
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (item.hideForBoard && options.isBoard) {
          return false;
        }

        if (!item.anyOf || item.anyOf.length === 0) {
          return true;
        }

        return canAny(...item.anyOf);
      }),
    }))
    .filter((section) => section.items.length > 0);
}
