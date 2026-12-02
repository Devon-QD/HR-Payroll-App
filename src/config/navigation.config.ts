import type { LucideIcon } from "lucide-react";
import {
  Briefcase,
  ClipboardList,
  Headset,
  Inbox,
  LifeBuoy,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Package,
  Settings,
  Users,
  Wallet,
  UserRound,
} from "lucide-react";

import { SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";

export type NavSectionId = "platform" | "people" | "finance" | "organisation";

/** Sidebar count shown beside an item (from /api/nav-counts). */
export type NavBadge = "inbox" | "messages" | "helpRequests" | "helpDesk" | "announcements";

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
  feature?: "messages";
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
        title: "Inbox",
        href: "/inbox",
        icon: Inbox,
        module: "core",
        badge: "inbox",
      },
      {
        title: "Messages",
        href: "/messages",
        icon: MessageSquare,
        module: "core",
        anyOf: ["messages.use"],
        badge: "messages",
        feature: "messages",
      },
      {
        title: "Announcements",
        href: "/announcements",
        icon: Megaphone,
        module: "core",
        badge: "announcements",
      },
      {
        title: "Help & requests",
        href: "/help",
        icon: LifeBuoy,
        module: "core",
        badge: "helpRequests",
        hideForBoard: true,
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
        anyOf: ["contracts.view", "contracts.manage"],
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
        title: "Assets",
        href: "/assets",
        icon: Package,
        module: "assets",
        anyOf: ["assets.view", "assets.manage"],
      },
      {
        title: "Reports",
        href: "/reports",
        icon: ClipboardList,
        module: "core",
        anyOf: ["reports.view"],
      },
    ],
  },
  {
    id: "organisation",
    label: "Organisation",
    showLabel: true,
    items: [
      {
        title: "Help desk",
        href: "/desk",
        icon: Headset,
        module: "core",
        badge: "helpDesk",
        anyOf: ["desk.hr.handle", "desk.accounts.handle", "desk.assets.handle", "desk.confidential"],
        hideForBoard: true,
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
