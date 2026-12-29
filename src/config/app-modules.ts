import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  History,
  PackageMinus,
  Banknote,
  Calculator,
  Clock,
  BellRing,
  BookMarked,
  BookOpen,
  Boxes,
  CalendarCheck,
  CalendarDays,
  ChartColumnBig,
  ChartPie,
  CircleDollarSign,
  CircleUserRound,
  ClipboardCheck,
  ClipboardList,
  FileClock,
  FilePlus2,
  FileSignature,
  FileStack,
  FolderOpen,
  Gift,
  House,
  Inbox,
  Landmark,
  LayoutDashboard,
  ListChecks,
  Mail,
  BarChart3,
  MapPin,
  Megaphone,
  MessageSquare,
  Network,
  Package,
  PackageCheck,
  PackagePlus,
  Receipt,
  Scale,
  Settings,
  ShieldCheck,
  Sparkles,
  Tags,
  TriangleAlert,
  UserPlus,
  Users,
  Wallet,
  Waypoints,
  Workflow,
} from "lucide-react";

import {
  filterSettingsGroups,
  settingsGroups,
  settingsItemPaths,
} from "@/src/config/settings-nav.config";
import {
  filterMeProfileTabs,
  meProfileTabs,
  type MeProfileTabId,
} from "@/src/modules/hr/lib/me-profile-tabs";
import type { NavBadge } from "@/src/config/navigation.config";
import { registerIcon } from "@/src/modules/assets/lib/register-icon";

/**
 * EdgeConnect application registry — the one place the shell learns which
 * applications exist, what they contain and who may see them. The rail, the
 * contextual panel, the All apps launcher, the phone drawer and the command
 * palette's Navigate group are all generated from here.
 *
 * Every destination is an existing route, and every `anyOf` mirrors the
 * guard on the page it opens (the server still checks; hiding a link is
 * never the access control). A new module (Procurement, Fleet, an
 * EdgeProjects link…) is one more entry in APP_MODULES.
 */

/** Any of these opens the governance pages (same as their guard). */
const GOVERNANCE_VIEW = ["governance.view", "governance.manage", "governance.authority.manage", "governance.workflow.publish"];

export type AppModuleId =
  | "home"
  | "me"
  | "people"
  | "finance"
  | "assets"
  | "registry"
  | "insights"
  | "settings";

/** A link inside an application's contextual panel. */
export type ShellNavItem = {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** Any one of these grants the link. Empty or absent: every signed-in person. */
  anyOf?: readonly string[];
  /** Hidden when the viewer holds any of these (it lives in another app for them). */
  hideIfAny?: readonly string[];
  /** Path prefixes this link owns (default: the href's path). Longest match wins. */
  match?: readonly string[];
  /** Own only the exact paths (href path plus `match`), not what lies below them. */
  exact?: boolean;
  /** Active only while the URL carries these search params (report categories). */
  query?: Readonly<Record<string, string>>;
  /** Live count from /api/nav-counts. */
  badge?: NavBadge;
  /** How many the link holds, shown quietly beside it (read with the page, not live). */
  total?: number;
  /** Address that returns this link's own live count, asked for only while its menu shows. */
  countUrl?: string;
  /** Organisation feature that must be on. */
  feature?: "messages" | "registry";
  /** Registry capability that must be on (Settings → Registry). */
  registryCapability?: string;
  /** Not offered to Board members (payroll-only). */
  hideForBoard?: boolean;
  /** Shown in the launcher / palette as a secondary line. */
  description?: string;
};

export type ShellNavGroup = {
  id: string;
  /** Small heading above the group; the first group usually has none. */
  label?: string;
  items: ShellNavItem[];
};

/** Everything the registry needs to decide what this viewer sees (client-safe). */
export type ShellNavViewer = {
  canAny: (...permissions: string[]) => boolean;
  isSystemAdmin: boolean;
  workforceCategory: string | null | undefined;
  /** Registry switched on for the organisation, and its own name for it. */
  registry: { enabled: boolean; label: string; off?: readonly string[] };
  /** Direct messages on (the nav counts endpoint returns a number). */
  messagesEnabled: boolean;
  /** Server-computed, request-scoped facts the client cannot derive. */
  server: ShellServerNav;
};

/** Computed on the server per full page load (see get-shell-nav-context.ts). */
export type ShellServerNav = {
  assetsEnabled: boolean;
  /** Assets sections the viewer's grants allow, or null when they have none. */
  assets: {
    sections: { key: string; label: string; href: string }[];
    setup: { key: string; label: string; href: string }[];
    canSubmitDrafts: boolean;
    /** False when the viewer sees stock only, not the asset register. */
    hasAssets?: boolean;
    /** The registers the viewer may open, each with its equipment and supplies counted together. */
    registers?: { id: string; code: string | null; name: string; total: number }[];
    /** Everything they may see, in a register or not. */
    allItems?: number;
    /** Inventory links the viewer's inventory.* permissions allow, or null without inventory.view. */
    inventory?: { receive: boolean; issue: boolean; transfer: boolean; stocktake: boolean; settings: boolean; requests: boolean } | null;
  } | null;
  me: { hasDirectReports: boolean; hasAppraisals: boolean };
};

export type AppModuleDefinition = {
  id: AppModuleId;
  /** Full name (launcher, panel title, tooltips). */
  name: string;
  /** Short rail label (≤ 8 characters reads best at 72px). */
  label: string;
  description: string;
  icon: LucideIcon;
  /**
   * Route ownership: paths that open this application even when no panel
   * link matches them (record pages, create forms). Longest prefix wins.
   */
  owns: { exact?: readonly string[]; prefixes: readonly string[] };
  /** Rail position: the main list, or anchored at the foot (Settings). */
  placement: "main" | "foot";
  /** Default order on the rail and in the launcher. */
  order: number;
  /** Can be unpinned from the rail (Home and Settings always stay). */
  pinnable: boolean;
  /** Rail badge: the sum of these live counts (only real, unread things). */
  badges?: readonly NavBadge[];
  /** Organisation feature the whole application depends on. */
  feature?: "registry" | "assets";
  /** Application-level permission (any one); links are still filtered one by one. */
  anyOf?: readonly string[];
  /** The contextual panel. */
  groups: (viewer: ShellNavViewer) => ShellNavGroup[];
};

/** A module after filtering for the viewer: only what they may open. */
export type ResolvedAppModule = Omit<AppModuleDefinition, "groups"> & {
  groups: ShellNavGroup[];
  /** First visible link: where the app opens when nothing is remembered. */
  defaultHref: string;
};

const PAYROLL_VIEW = [
  "payroll.view",
  "payroll.setup",
  "payroll.manage",
] as const;
const REGISTRY_VIEW = [
  "registry.generate",
  "registry.view_department",
  "registry.view",
  "registry.manage",
] as const;

/**
 * Report permissions per hub category. Literal (client bundle must not pull
 * the server report modules); app-modules.test.ts keeps them equal to
 * REPORT_DEFINITIONS. reports.view opens every report.
 */
export const REPORT_CATEGORY_PERMISSIONS = {
  payroll: [
    "reports.view",
    "payroll.view",
    "payroll.setup",
    "payroll.manage",
    "payroll.prior_employment.verify",
  ],
  people: [
    "reports.view",
    "contracts.view",
    "contracts.manage",
    "leave.approve",
    "leave.manage",
    "people.directory.view",
    "people.manage",
  ],
  assets: ["reports.view", "assets.view", "assets.manage", "inventory.view"],
  administration: ["reports.view", "administration.view"],
} as const;

/** My Profile links follow the profile tabs exactly (same rules, same order). */
function meGroups(viewer: ShellNavViewer): ShellNavGroup[] {
  const { primary, more } = filterMeProfileTabs(meProfileTabs, {
    canAny: viewer.canAny,
    workforceCategory: viewer.workforceCategory,
    assetsEnabled: viewer.server.assetsEnabled,
    hasDirectReports: viewer.server.me.hasDirectReports,
    hasAppraisals: viewer.server.me.hasAppraisals,
  });
  const tabMatch: Partial<Record<MeProfileTabId, string[]>> = {
    documents: ["/me/documents", "/me/qualifications"],
    payslips: [
      "/me/payslips",
      "/me/payslip",
      "/me/expenses",
      "/me/td4",
      "/me/gratuity",
    ],
  };
  const profile: ShellNavItem[] = [...primary, ...more]
    // Appraisals: the cross-role /appraisals list below covers the viewer's own.
    .filter((tab) => tab.id !== "appraisals")
    .map((tab) => ({
      id: `me-${tab.id}`,
      label:
        tab.id === "profile"
          ? "My profile"
          : tab.id === "documents"
            ? "My documents"
            : tab.label,
      href: tab.href,
      icon: tab.icon,
      match: tabMatch[tab.id],
      exact: tab.id === "profile",
    }));
  return [
    { id: "me-profile", label: "Profile", items: profile },
    {
      id: "me-work",
      label: "My work",
      items: [
        {
          // Own appraisals, the ones they supervise or approve (the same
          // list the old sidebar opened for every employee).
          id: "me-appraisals",
          label: "Appraisals",
          href: "/appraisals",
          icon: ClipboardCheck,
          anyOf: ["people.profile.view_own"],
          hideIfAny: ["people.manage"],
          match: ["/appraisals", "/me/appraisals"],
          hideForBoard: true,
        },
        ...(viewer.server.me.hasDirectReports
          ? [
              {
                // Letters HR has sent to the viewer's reports.
                id: "me-team-documents",
                label: "Team letters",
                href: "/people/team-documents",
                icon: FileStack,
                anyOf: ["people.profile.view_own"],
                hideForBoard: true,
              },
            ]
          : []),
        ...(viewer.server.assetsEnabled
          ? [
              {
                // Asking for toner, stationery and the like. People who see
                // stock also find it under Resources → Inventory.
                id: "me-stock-requests",
                label: "Stock requests",
                href: "/assets/attention?view=requests",
                match: ["/assets/attention", "/assets/inventory/requests"],
                icon: ClipboardList,
                anyOf: ["inventory.request"],
                hideIfAny: ["inventory.view"],
                hideForBoard: true,
              },
            ]
          : []),
        {
          id: "me-security",
          label: "Security & sign-in",
          href: "/account/security",
          icon: ShieldCheck,
          match: ["/account"],
        },
      ],
    },
  ];
}

export const APP_MODULES: readonly AppModuleDefinition[] = [
  {
    id: "home",
    name: "Home",
    label: "Home",
    description:
      "Your day at a glance: what needs you, messages and announcements.",
    icon: House,
    owns: {
      exact: ["/"],
      prefixes: [
        "/messages",
        "/announcements",
        "/notifications",
        "/sign-off",
        "/guides",
        "/whats-new",
        "/comments",
      ],
    },
    placement: "main",
    order: 0,
    pinnable: false,
    badges: ["messages", "announcements"],
    groups: () => [
      {
        id: "home-main",
        label: "Activity",
        items: [
          {
            id: "home-overview",
            label: "Overview",
            href: "/",
            icon: LayoutDashboard,
            exact: true,
          },
          {
            id: "home-todo",
            label: "Notifications",
            href: "/notifications",
            icon: Inbox,
          },
          {
            id: "home-messages",
            label: "Messages",
            href: "/messages",
            icon: MessageSquare,
            badge: "messages",
            feature: "messages",
            hideForBoard: true,
          },
          {
            id: "home-announcements",
            label: "Announcements",
            href: "/announcements",
            icon: Megaphone,
            badge: "announcements",
            match: ["/announcements", "/sign-off"],
          },
        ],
      },
      {
        id: "home-help",
        label: "Help",
        items: [
          {
            id: "home-guides",
            label: "Guides",
            href: "/guides",
            icon: BookOpen,
          },
          {
            id: "home-whats-new",
            label: "What's new",
            href: "/whats-new",
            icon: Sparkles,
          },
        ],
      },
    ],
  },
  {
    id: "me",
    name: "My Profile",
    label: "Me",
    description: "Your profile, leave, pay, documents, contracts and assets.",
    icon: CircleUserRound,
    owns: { prefixes: ["/me", "/account", "/expenses"] },
    placement: "main",
    order: 1,
    pinnable: true,
    groups: meGroups,
  },
  {
    id: "people",
    name: "People",
    label: "People",
    description:
      "Employees, leave, contracts, appraisals, cases and the organisation chart.",
    icon: Users,
    owns: {
      prefixes: [
        "/people",
        "/contracts",
        "/cases",
        "/appraisals",
        "/documents",
        "/change-requests",
        "/governance",
      ],
    },
    placement: "main",
    order: 2,
    pinnable: true,
    groups: () => [
      {
        id: "people-main",
        label: "Management",
        items: [
          {
            id: "people-directory",
            label: "Employees",
            href: "/people",
            icon: Users,
            anyOf: ["people.directory.view", "people.manage"],
            match: ["/people/employees"],
          },
          {
            id: "people-structure",
            label: "Organisation",
            href: "/people/structure",
            icon: Network,
            anyOf: ["people.directory.view", "people.manage", ...GOVERNANCE_VIEW],
          },
          {
            id: "people-contracts",
            label: "Contracts",
            href: "/contracts",
            icon: FileSignature,
            anyOf: ["contracts.view", "contracts.manage", "people.manage"],
          },
          {
            id: "people-appraisals",
            label: "Appraisals",
            href: "/appraisals",
            icon: ClipboardCheck,
            anyOf: ["people.manage"],
            hideForBoard: true,
          },
          {
            id: "people-cases",
            label: "Cases",
            href: "/cases",
            icon: Scale,
            anyOf: ["cases.manage"],
            hideForBoard: true,
          },
        ],
      },
      {
        id: "people-governance",
        label: "Governance",
        items: [
          { id: "governance-people", label: "People and access", href: "/governance/people", icon: Users, anyOf: GOVERNANCE_VIEW, hideForBoard: true },
          { id: "governance-relationships", label: "Relationships", href: "/governance/relationships", icon: Waypoints, anyOf: GOVERNANCE_VIEW, hideForBoard: true },
          { id: "governance-authority", label: "Authority", href: "/governance/authority", icon: ShieldCheck, anyOf: GOVERNANCE_VIEW, hideForBoard: true },
          { id: "governance-studio", label: "Workflow Studio", href: "/governance/studio", icon: Workflow, anyOf: GOVERNANCE_VIEW, hideForBoard: true },
          { id: "governance-exceptions", label: "Exceptions", href: "/governance/exceptions", icon: TriangleAlert, anyOf: [...GOVERNANCE_VIEW, "leave.manage", "people.manage", "inventory.issue"], hideForBoard: true },
        ],
      },
      {
        id: "people-leave",
        label: "Leave",
        items: [
          {
            id: "people-leave-requests",
            label: "Leave requests",
            href: "/people/leave",
            icon: ClipboardList,
            anyOf: ["leave.approve", "leave.manage", "people.directory.view"],
          },
          {
            id: "people-leave-approvals",
            label: "Approvals",
            href: "/people/leave/approvals",
            icon: CalendarCheck,
            anyOf: ["leave.approve", "leave.manage"],
          },
          {
            id: "people-leave-calendar",
            label: "Who's out",
            href: "/people/leave/calendar",
            icon: CalendarDays,
            anyOf: ["leave.manage", "leave.approve", "people.directory.view"],
          },
          {
            id: "people-leave-balances",
            label: "Balances",
            href: "/people/leave/balances",
            icon: ChartColumnBig,
            anyOf: ["leave.manage", "people.manage", "leave.approve"],
          },
        ],
      },
      {
        id: "people-records",
        label: "Records",
        items: [
          {
            id: "people-documents",
            label: "Employee documents",
            href: "/people/documents",
            icon: FolderOpen,
            anyOf: ["people.manage"],
          },
          {
            id: "people-lifecycle",
            label: "People lifecycle",
            href: "/people/lifecycle",
            icon: UserPlus,
            anyOf: ["people.manage"],
          },
          {
            id: "people-change-requests",
            label: "Change requests",
            href: "/people/change-requests",
            icon: ListChecks,
            anyOf: ["people.manage"],
            match: ["/people/change-requests", "/change-requests"],
          },
          {
            id: "people-drafts",
            label: "Drafts",
            href: "/people/drafts",
            icon: FilePlus2,
            anyOf: ["people.manage", "people.intake.submit"],
          },
          {
            // Expense administrators without payroll access approve claims here.
            id: "people-expenses",
            label: "Expense claims",
            href: "/payroll/expenses",
            icon: Receipt,
            anyOf: ["people.manage"],
            hideIfAny: [...PAYROLL_VIEW],
          },
        ],
      },
    ],
  },
  {
    id: "finance",
    name: "Finance",
    label: "Finance",
    description:
      "Payroll readiness, pay runs, salaries, gratuity, expenses and bank changes.",
    icon: Landmark,
    owns: { prefixes: ["/payroll"] },
    placement: "main",
    order: 3,
    pinnable: true,
    // Same as the old Payroll sidebar entry: HR expense administrators
    // without payroll access approve claims from People instead.
    anyOf: PAYROLL_VIEW,
    groups: () => [
      {
        id: "finance-payroll",
        label: "Payroll",
        items: [
          {
            id: "finance-readiness",
            label: "Readiness",
            href: "/payroll",
            icon: Users,
            anyOf: PAYROLL_VIEW,
            exact: true,
            match: ["/payroll/employees", "/payroll/print"],
          },
          {
            id: "finance-runs",
            label: "Pay runs",
            href: "/payroll/runs",
            icon: Wallet,
            anyOf: PAYROLL_VIEW,
          },
          {
            id: "finance-hours",
            label: "Hours",
            href: "/payroll/hours",
            icon: Clock,
            anyOf: PAYROLL_VIEW,
          },
          {
            id: "finance-salaries",
            label: "Salaries",
            href: "/payroll/salaries",
            icon: CircleDollarSign,
            anyOf: PAYROLL_VIEW,
          },
          {
            id: "finance-board",
            label: "Board members",
            href: "/payroll/board",
            icon: Landmark,
            anyOf: PAYROLL_VIEW,
          },
        ],
      },
      {
        id: "finance-payments",
        label: "Payments",
        items: [
          {
            id: "finance-expenses",
            label: "Expense claims",
            href: "/payroll/expenses",
            icon: Receipt,
            anyOf: ["payroll.manage", "people.manage"],
          },
          {
            id: "finance-gratuity",
            label: "Gratuity",
            href: "/payroll/gratuity",
            icon: Gift,
            anyOf: PAYROLL_VIEW,
          },
          {
            id: "finance-bank-changes",
            label: "Bank changes",
            href: "/payroll/bank-changes",
            icon: Banknote,
            anyOf: ["payroll.bank_accounts.update", "payroll.manage"],
            match: ["/payroll/bank-changes", "/payroll/payment-instructions"],
          },
        ],
      },
      {
        id: "finance-more",
        label: "Statutory & reports",
        items: [
          {
            id: "finance-calculator",
            label: "Payroll Calculator",
            href: "/payroll/calculator",
            icon: Calculator,
            anyOf: PAYROLL_VIEW,
          },
          {
            id: "finance-settings",
            label: "Statutory rates",
            href: "/payroll/settings",
            icon: Settings,
            anyOf: PAYROLL_VIEW,
          },
          {
            id: "finance-reports",
            label: "Payroll reports",
            href: "/reports?category=payroll",
            icon: ChartColumnBig,
            anyOf: REPORT_CATEGORY_PERMISSIONS.payroll,
            match: ["/reports/payroll"],
            query: { category: "payroll" },
          },
        ],
      },
    ],
  },
  {
    id: "assets",
    name: "Resources",
    label: "Resources",
    description:
      "Equipment and supplies: who has them, how many are left, where they are and what was done.",
    icon: Package,
    owns: { prefixes: ["/assets"] },
    placement: "main",
    order: 4,
    pinnable: true,
    feature: "assets",
    groups: (viewer) => {
      const nav = viewer.server.assets;
      if (!viewer.server.assetsEnabled || !nav) return [];
      const hasAssets = nav.hasAssets !== false;
      const inv = nav.inventory ?? null;
      const section = (key: string) => nav.sections.find((s) => s.key === key);
      const link = (
        id: string,
        label: string,
        href: string,
        icon: LucideIcon,
        extra: Partial<ShellNavItem> = {},
      ): ShellNavItem => ({ id, label, href, icon, ...extra });
      const pick = (items: (ShellNavItem | null | undefined | false)[]) =>
        items.filter((item): item is ShellNavItem => Boolean(item));

      // One list for equipment and supplies; each register is that list, narrowed.
      const main = pick([
        link("assets-overview", "Overview", "/assets/overview", LayoutDashboard),
        link("assets-items", "All items", "/assets", Boxes, { total: nav.allItems }),
        link("assets-attention", "Needs attention", "/assets/attention", BellRing, { countUrl: "/api/assets/attention-count", match: ["/assets/inventory/requests"] }),
      ]);
      const registers = (nav.registers ?? []).map((register) =>
        link(`assets-register-${register.id}`, register.name, `/assets?register=${encodeURIComponent(register.id)}`, registerIcon(register.code), {
          query: { register: register.id },
          total: register.total,
        }),
      );
      const verification = section("verification");
      const track = pick([
        hasAssets && section("locations") && link("assets-locations", "Locations", "/assets/locations", MapPin),
        (hasAssets || inv) && link("assets-people", "People and usage", "/assets/people", Users, { match: ["/assets/departments", "/assets/holders"] }),
        (hasAssets || inv) && link("assets-activity", "Activity", "/assets/activity", History, { match: ["/assets/inventory/movements"] }),
        hasAssets && verification && link("assets-verification", "Verification", verification.href, PackageCheck),
        inv?.stocktake && link("assets-inventory-stocktakes", "Stocktakes", "/assets/inventory/stocktakes", ClipboardCheck),
      ]);
      const work = pick([
        inv?.receive && link("assets-inventory-receive", "Receive stock", "/assets/inventory/receive", PackagePlus),
        inv?.issue && link("assets-inventory-issue", "Issue stock", "/assets/inventory/issue", PackageMinus),
        inv?.transfer && link("assets-inventory-transfer", "Move stock", "/assets/inventory/transfer", ArrowLeftRight),
      ]);
      const setupFirst = nav.setup[0];
      const manage = pick([
        link("assets-reports", "Reports", "/reports?category=assets", ChartColumnBig, {
          anyOf: REPORT_CATEGORY_PERMISSIONS.assets,
          match: ["/reports/assets"],
          query: { category: "assets" },
        }),
        inv?.settings && link("assets-inventory-settings", "Stock settings", "/assets/inventory/settings", Settings),
        hasAssets && setupFirst && link("assets-setup", "Asset setup", setupFirst.href, Tags, {
          match: ["/assets/setup", "/assets/access"],
        }),
      ]);
      return [
        { id: "assets-main", items: main },
        { id: "assets-registers", label: "Registers", items: registers },
        { id: "assets-track", label: "Track", items: track },
        { id: "assets-work", label: "Work", items: work },
        { id: "assets-manage", label: "Manage", items: manage },
      ];
    },
  },
  {
    id: "registry",
    name: "Registry",
    label: "Registry",
    description:
      "Official reference numbers for letters, board notes and any other matter.",
    icon: BookMarked,
    owns: { prefixes: ["/registry"] },
    placement: "main",
    order: 5,
    pinnable: true,
    feature: "registry",
    groups: () => [
      {
        id: "registry-main",
        label: "References",
        items: [
          {
            id: "registry-register",
            label: "Register",
            href: "/registry",
            icon: BookMarked,
            anyOf: REGISTRY_VIEW,
            feature: "registry",
          },
          {
            id: "registry-new",
            label: "Generate reference",
            href: "/registry/new",
            icon: FilePlus2,
            anyOf: ["registry.generate"],
            feature: "registry",
          },
        ],
      },
      {
        id: "registry-governance",
        label: "Governance",
        items: [
          { id: "registry-correspondence", label: "Correspondence", href: "/registry/correspondence", icon: Mail, anyOf: REGISTRY_VIEW, feature: "registry", registryCapability: "correspondence" },
          { id: "registry-meetings", label: "Meetings", href: "/registry/meetings", icon: CalendarDays, anyOf: REGISTRY_VIEW, feature: "registry", registryCapability: "meetings" },
          { id: "registry-approvals", label: "Requisitions", href: "/registry/approvals", icon: ClipboardList, anyOf: REGISTRY_VIEW, feature: "registry", registryCapability: "requisitions" },
          { id: "registry-actions", label: "Actions", href: "/registry/actions", icon: ListChecks, anyOf: REGISTRY_VIEW, feature: "registry", registryCapability: "actions" },
          { id: "registry-reports", label: "Reports", href: "/registry/reports", icon: BarChart3, anyOf: REGISTRY_VIEW, feature: "registry", registryCapability: "reports" },
        ],
      },
      {
        id: "registry-setup",
        label: "Setup",
        items: [
          {
            id: "registry-settings",
            label: "Registry set-up",
            href: "/settings/registry",
            icon: Settings,
            anyOf: ["registry.manage", "registry.numbering.manage"],
            feature: "registry",
          },
        ],
      },
    ],
  },
  {
    id: "insights",
    name: "Insights",
    label: "Insights",
    description: "Reports and dashboards for people, payroll and assets.",
    icon: ChartPie,
    owns: { prefixes: ["/reports"] },
    placement: "main",
    order: 6,
    pinnable: true,
    groups: () => [
      {
        id: "insights-main",
        label: "Overview",
        items: [
          {
            id: "insights-all",
            label: "All reports",
            href: "/reports",
            icon: ClipboardList,
            exact: true,
            anyOf: [
              ...new Set(Object.values(REPORT_CATEGORY_PERMISSIONS).flat()),
            ],
          },
          {
            id: "insights-overview",
            label: "Overview",
            href: "/reports/overview",
            icon: LayoutDashboard,
            anyOf: ["reports.view", "administration.view"],
          },
          {
            id: "insights-dashboards",
            label: "Insights",
            href: "/reports/insights",
            icon: ChartPie,
            anyOf: ["reports.view", "administration.view"],
          },
        ],
      },
      {
        id: "insights-categories",
        label: "Reports",
        items: [
          {
            id: "insights-people",
            label: "People & HR",
            href: "/reports?category=people",
            icon: Users,
            anyOf: REPORT_CATEGORY_PERMISSIONS.people,
            match: ["/reports/people"],
            query: { category: "people" },
          },
          {
            id: "insights-payroll",
            label: "Payroll",
            href: "/reports?category=payroll",
            icon: Wallet,
            anyOf: REPORT_CATEGORY_PERMISSIONS.payroll,
            match: ["/reports/payroll"],
            query: { category: "payroll" },
          },
          {
            id: "insights-assets",
            label: "Assets",
            href: "/reports?category=assets",
            icon: Package,
            anyOf: REPORT_CATEGORY_PERMISSIONS.assets,
            match: ["/reports/assets"],
            query: { category: "assets" },
          },
          {
            id: "insights-administration",
            label: "Administration",
            href: "/reports?category=administration",
            icon: FileClock,
            anyOf: REPORT_CATEGORY_PERMISSIONS.administration,
            query: { category: "administration" },
          },
        ],
      },
    ],
  },
  {
    id: "settings",
    name: "Settings",
    label: "Settings",
    description:
      "Organisation, workflows, payroll and tax, users and access, and the system.",
    icon: Settings,
    owns: { prefixes: ["/settings", "/administration"] },
    placement: "foot",
    order: 99,
    pinnable: false,
    groups: (viewer) => {
      const groups = filterSettingsGroups({
        canAny: viewer.canAny,
        isSystemAdmin: viewer.isSystemAdmin,
        assetsEnabled: viewer.server.assetsEnabled,
      });
      if (groups.length === 0) return [];
      return [
        {
          id: "settings-home",
          items: [
            {
              id: "settings-overview",
              label: "All settings",
              href: "/settings",
              icon: Settings,
              exact: true,
            },
          ],
        },
        ...groups
          .map((group) => ({
            id: `settings-${group.id}`,
            label: group.label,
            items: group.items
              // Registry set-up is offered only while the Registry is switched on.
              .filter((item) => viewer.registry.enabled || !item.href.startsWith("/settings/registry"))
              .map((item) => ({
              id: `settings-${group.id}-${item.href}`,
              label: item.label,
              href: item.href,
              icon: item.icon,
              description: item.description,
              match: settingsItemPaths(item),
            })),
          })),
      ].filter((group) => group.items.length > 0);
    },
  },
];

/** Path and parsed query of an href ("/reports?category=x#y"). */
export function splitHref(href: string): {
  path: string;
  query: URLSearchParams;
} {
  const [beforeHash] = href.split("#");
  const [path, search = ""] = (beforeHash ?? "").split("?");
  return { path: path || "/", query: new URLSearchParams(search) };
}

function prefixMatches(pathname: string, prefix: string): boolean {
  if (prefix === "/") return pathname === "/";
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * How specifically `item` claims the URL: the length of its longest matching
 * prefix (plus a bonus when its query matches), or -1.
 */
export function itemMatchScore(
  item: ShellNavItem,
  pathname: string,
  search?: URLSearchParams | null,
): number {
  const own = splitHref(item.href).path;
  const prefixes = [own, ...(item.match ?? [])];
  let best = -1;
  for (const prefix of prefixes) {
    const hit =
      item.exact && prefix === own
        ? pathname === prefix
        : prefixMatches(pathname, prefix);
    if (hit) best = Math.max(best, prefix.length);
  }
  if (best < 0) return -1;
  // A query link (a report category) owns its hub path only while the URL
  // carries that query, and then beats the bare hub link.
  if (item.query && pathname === own) {
    const queryHit = Object.entries(item.query).every(
      ([key, value]) => search?.get(key) === value,
    );
    return queryHit ? best + 1000 : -1;
  }
  return best;
}

function itemAllowed(item: ShellNavItem, viewer: ShellNavViewer): boolean {
  if (item.hideForBoard && viewer.workforceCategory === "BOARD") return false;
  if (item.feature === "registry" && !viewer.registry.enabled) return false;
  if (item.registryCapability && viewer.registry.off?.includes(item.registryCapability)) return false;
  if (item.feature === "messages" && !viewer.messagesEnabled) return false;
  if (item.anyOf && item.anyOf.length > 0 && !viewer.canAny(...item.anyOf))
    return false;
  if (
    item.hideIfAny &&
    item.hideIfAny.length > 0 &&
    viewer.canAny(...item.hideIfAny)
  )
    return false;
  return true;
}

/** Applications and links this viewer may open, in registry order. */
export function resolveAppModules(viewer: ShellNavViewer): ResolvedAppModule[] {
  const resolved: ResolvedAppModule[] = [];
  for (const definition of APP_MODULES) {
    if (definition.feature === "registry" && !viewer.registry.enabled) continue;
    if (definition.feature === "assets" && !viewer.server.assetsEnabled)
      continue;
    if (definition.anyOf && !viewer.canAny(...definition.anyOf)) continue;
    const groups = definition
      .groups(viewer)
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => itemAllowed(item, viewer)),
      }))
      .filter((group) => group.items.length > 0);
    const first = groups[0]?.items[0];
    if (!first) continue;
    const { groups: _unused, ...rest } = definition;
    void _unused;
    resolved.push({
      ...rest,
      name:
        definition.id === "registry" ? viewer.registry.label : definition.name,
      groups,
      defaultHref: first.href,
    });
  }
  return resolved;
}

/** Specificity with which `module` claims the path (owns or a link), or -1. */
export function moduleClaim(
  app: ResolvedAppModule,
  pathname: string,
  search?: URLSearchParams | null,
): number {
  let owned = -1;
  if (app.owns.exact?.includes(pathname)) owned = pathname.length;
  for (const prefix of app.owns.prefixes) {
    if (prefixMatches(pathname, prefix)) owned = Math.max(owned, prefix.length);
  }
  let best = owned;
  for (const group of app.groups) {
    for (const item of group.items) {
      best = Math.max(best, itemMatchScore(item, pathname, search));
    }
  }
  // On a tie the app that owns the route wins (Insights for a report
  // category Finance also links to).
  return best < 0 ? -1 : best + (owned >= 0 ? 0.5 : 0);
}

/**
 * The application a URL belongs to. A destination two apps share (Payroll
 * settings in Finance and Settings) stays with `preferred` — the app the
 * person was in — so the panel never jumps away under them.
 */
export function resolveActiveModule(
  modules: readonly ResolvedAppModule[],
  pathname: string,
  search?: URLSearchParams | null,
  preferred?: AppModuleId | null,
): ResolvedAppModule | null {
  let winner: ResolvedAppModule | null = null;
  let winnerScore = -1;
  for (const app of modules) {
    const score = moduleClaim(app, pathname, search);
    if (score < 0) continue;
    if (preferred && app.id === preferred) return app;
    if (score > winnerScore) {
      winner = app;
      winnerScore = score;
    }
  }
  return winner;
}

/** The panel link that owns the URL inside `module` (longest match), or null. */
export function resolveActiveItem(
  app: ResolvedAppModule,
  pathname: string,
  search?: URLSearchParams | null,
): ShellNavItem | null {
  let winner: ShellNavItem | null = null;
  let winnerScore = -1;
  for (const group of app.groups) {
    for (const item of group.items) {
      const score = itemMatchScore(item, pathname, search);
      if (score > winnerScore) {
        winner = item;
        winnerScore = score;
      }
    }
  }
  return winner;
}

/**
 * Whether a remembered URL may be restored for `module`: it must still
 * belong to the app and sit under a link the viewer can open now. The page
 * itself is still guarded on the server.
 */
export function isRestorableHref(
  app: ResolvedAppModule,
  href: string,
): boolean {
  const { path, query } = splitHref(href);
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (/\/print(\/|$)/.test(path)) return false;
  return resolveActiveItem(app, path, query) !== null;
}

/** Every link, flattened (command palette, launcher search). */
export function flattenModuleItems(app: ResolvedAppModule): ShellNavItem[] {
  return app.groups.flatMap((group) => group.items);
}

/** Exposed for tests: every Settings href in the catalogue. */
export const SETTINGS_HREFS = settingsGroups.flatMap((group) =>
  group.items.map((item) => item.href),
);
