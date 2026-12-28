import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ArrowRightLeft,
  BookMarked,
  BookOpenCheck,
  Boxes,
  Building2,
  CalendarDays,
  DatabaseBackup,
  ClipboardCheck,
  ClipboardList,
  Eye,
  FileCheck2,
  FileClock,
  FileSpreadsheet,
  FileText,
  Gift,
  Handshake,
  Hash,
  Headset,
  HeartPulse,
  IdCard,
  ImageIcon,
  Landmark,
  Layers,
  ListChecks,
  LockKeyhole,
  Mail,
  MapPin,
  MapPinned,
  Network,
  PackageOpen,
  Palette,
  Percent,
  Receipt,
  RefreshCw,
  Route,
  Scale,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tags,
  ToggleRight,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Waypoints,
  Workflow,
} from "lucide-react";

import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";

export type SettingsGroupId =
  | "organization"
  | "workflows"
  | "registry"
  | "assets"
  | "people"
  | "leave"
  | "payroll"
  | "banking"
  | "notifications"
  | "access"
  | "system";

export type SettingsItem = {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  /** Permission codes that grant access (any one is enough). */
  anyOf: readonly string[];
  /** Only shown to SYSTEM_ADMINISTRATOR accounts. */
  systemAdminOnly?: boolean;
  /** Additionally required (every one), e.g. a write permission. */
  allOf?: readonly string[];
  /** Shown to anyone who can open Settings at all (`anyOf` left empty). */
  anyoneInSettings?: boolean;
  /** Hidden from anyone holding one of these: another item covers it for them. */
  hideIfAny?: readonly string[];
  /** Pages shown as tabs under one link; the first is `href`. All share its guard. */
  tabs?: readonly SettingsTab[];
  /** Other paths that keep this link highlighted. */
  alsoOwns?: readonly string[];
  /** Only offered while the organisation uses this part of the app. */
  feature?: "assets";
};

export type SettingsTab = { label: string; href: string };

export type SettingsGroup = {
  id: SettingsGroupId;
  label: string;
  description: string;
  items: readonly SettingsItem[];
};

const ADMINISTRATION_VIEW = ["administration.view"] as const;
/** Same as the guard on /settings/setup and on naming the organisation. */
export const SETUP_MANAGE = ["administration.manage", "administration.manage_organization"] as const;
const PAYROLL_VIEW = PAYROLL_VIEW_CAPABILITIES;
const LEAVE_MANAGE = ["leave.manage"] as const;
const REGISTRY_MANAGE = ["registry.manage"] as const;
const REGISTRY_SETTINGS = ["registry.manage", "registry.numbering.manage"] as const;
const PEOPLE_MANAGE = ["people.manage"] as const;
const ASSETS_MANAGE = ["assets.manage"] as const;
/** Same as the guard on the governance pages. */
export const GOVERNANCE_VIEW = [
  "governance.view",
  "governance.manage",
  "governance.authority.manage",
  "governance.workflow.publish",
] as const;
/** Same as the guard on /payroll/settings/expense-categories. */
const EXPENSE_ADMIN = ["payroll.manage", "people.manage"] as const;
/** Same as the guard on /people/leave/cover. */
export const LEAVE_COVER_VIEW = ["leave.manage", "people.manage", "governance.manage"] as const;
const CONTRACTS_MANAGE = ["contracts.manage", "people.manage"] as const;
/** Same as the guard on /settings/approvals. */
export const APPROVAL_POLICIES_VIEW = ["administration.view", "people.manage"] as const;

/**
 * Settings hub catalog. Items keep their existing routes; the hub only
 * regroups them. Each `anyOf` must match the guard on the target page.
 */
export const settingsGroups: readonly SettingsGroup[] = [
  {
    id: "organization",
    label: "Organisation",
    description: "Who you are and how the app looks.",
    items: [
      {
        label: "Get set up",
        description:
          "What a new organisation needs before its first pay run, and what is still missing.",
        href: "/settings/setup",
        icon: ListChecks,
        anyOf: SETUP_MANAGE,
      },
      {
        label: "Company profile",
        description:
          "Legal name, contacts, time zone, currency, and date format. Also used in the sidebar and emails.",
        href: "/administration/organization",
        icon: Building2,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Branding & sign-in page",
        description:
          "Colour theme (also on the sign-in page), area colours, animations, and the image on Home.",
        href: "/administration/appearance",
        icon: Palette,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Departments & positions",
        description:
          "Organisation structure and reporting lines, managed in People.",
        href: "/people/structure",
        icon: Network,
        anyOf: PEOPLE_MANAGE,
      },
      {
        label: "Locations",
        description:
          "Sites, buildings, floors and rooms, used for assets and for where people work.",
        href: "/assets/locations",
        icon: MapPin,
        anyOf: ASSETS_MANAGE,
        feature: "assets",
      },
      {
        label: "Where people work",
        description:
          "The location each person works at, so announcements can go to one place.",
        href: "/announcements/work-locations",
        icon: MapPinned,
        anyOf: PEOPLE_MANAGE,
      },
    ],
  },
  {
    id: "people",
    label: "People & HR",
    description: "What goes on employee records and letters.",
    items: [
      {
        label: "Employment setup",
        description:
          "Operating model, employment models, fields, overview layouts, register views, contract numbering and which documents the employee file asks for.",
        href: "/settings/employment",
        icon: Settings2,
        anyOf: ["employment_config.view", "employment_config.manage"],
      },
      {
        label: "Collective agreements",
        description:
          "Agreements a contract can fall under, for sick leave policies.",
        href: "/people/collective-agreements",
        icon: Handshake,
        anyOf: PEOPLE_MANAGE,
      },
      {
        label: "Letter templates",
        description:
          "Standard letters generated for employees.",
        href: "/people/documents/templates",
        icon: FileText,
        anyOf: PEOPLE_MANAGE,
      },
      {
        label: "Joining & leaving tasks",
        description:
          "The tasks a new onboarding or exit case starts with.",
        href: "/people/lifecycle/templates",
        icon: UserPlus,
        anyOf: PEOPLE_MANAGE,
      },
      {
        label: "Appraisal templates",
        description:
          "Sections, questions, weights and what each rating means.",
        href: "/appraisals/templates",
        icon: ClipboardList,
        anyOf: PEOPLE_MANAGE,
      },
    ],
  },
  {
    id: "leave",
    label: "Leave",
    description: "Leave categories, the leave year, holidays and who sees whose leave.",
    items: [
      {
        label: "Leave Policy Studio",
        description:
          "Every leave setting in one place: profiles, days, rules, documents, approvals, pay and history.",
        href: "/people/leave/studio",
        icon: BookMarked,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave types",
        description:
          "Leave categories, balances, documents, and the events a leave is given for.",
        href: "/people/leave/types",
        icon: Layers,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Employment profiles",
        description:
          "Which leave each group of staff is offered and what it is called, from a date, and who is in each group.",
        href: "/people/leave/profiles",
        icon: IdCard,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Policy sources",
        description:
          "The Acts, circulars and agreements your leave rules rely on, and whether HR has checked them.",
        href: "/people/leave/sources",
        icon: BookOpenCheck,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Try a leave policy",
        description:
          "See what would happen if someone asked for leave, before it is real. Nothing is saved.",
        href: "/people/leave/simulator",
        icon: ListChecks,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave documents",
        description:
          "The documents leave types can ask for, such as a medical certificate.",
        href: "/people/leave/document-kinds",
        icon: FileCheck2,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Sick leave policies",
        description:
          "How sick leave past the ordinary entitlement is handled: stages, pay and who each policy covers.",
        href: "/people/leave/sick-policies",
        icon: HeartPulse,
        anyOf: LEAVE_MANAGE,
        tabs: [
          { label: "Policies", href: "/people/leave/sick-policies" },
          { label: "Pay classes", href: "/people/leave/sick-pay-classes" },
        ],
      },
      {
        label: "Leave rules",
        description:
          "Whether personal leave comes out of vacation, when leave can be taken, and use it or lose it.",
        href: "/people/leave/rules",
        icon: Scale,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave year & holidays",
        description:
          "Public holidays, and whether the leave year follows the calendar, the anniversary or the contract.",
        href: "/people/leave/holidays",
        icon: CalendarDays,
        anyOf: LEAVE_MANAGE,
        tabs: [
          { label: "Public holidays", href: "/people/leave/holidays" },
          { label: "Leave year", href: "/people/leave/year" },
        ],
      },
      {
        label: "Who sees whose leave",
        description:
          "Who can see whose leave on the Who's Out calendar.",
        href: "/people/leave/visibility",
        icon: Eye,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave cover limits",
        description:
          "How many people must stay at work in each department, and how many can be away at once.",
        href: "/people/leave/cover",
        icon: Users,
        anyOf: LEAVE_COVER_VIEW,
      },
      {
        label: "Duty forms",
        description:
          "Resumption of duty after leave and assumption of duty for contracts: when one is needed, and what is still open.",
        href: "/people/leave/duty",
        icon: ClipboardCheck,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Absence patterns",
        description:
          "Bands for the sick-leave Bradford score shown in the leave register.",
        href: "/people/leave/absence-patterns",
        icon: Activity,
        anyOf: LEAVE_MANAGE,
      },
    ],
  },
  {
    id: "workflows",
    label: "Approvals",
    description: "Who approves, signs and acknowledges what, across the app.",
    items: [
      {
        label: "Approval routes",
        description:
          "Every approval and sign-off route in one place, with health checks for gaps and risks.",
        href: "/settings/approvals",
        icon: ShieldCheck,
        anyOf: APPROVAL_POLICIES_VIEW,
      },
      {
        label: "Contract approval",
        description:
          "Who reviews and approves new and changed employment contracts.",
        href: "/settings/approvals/contract-employment",
        icon: Workflow,
        anyOf: CONTRACTS_MANAGE,
        hideIfAny: APPROVAL_POLICIES_VIEW,
      },
      {
        label: "Leave approval options",
        description:
          "Reminders and escalation, alternative chains for some people, and use-or-lose alerts.",
        href: "/people/leave/workflow",
        icon: Route,
        anyOf: LEAVE_MANAGE,
        tabs: [
          { label: "Routes & alerts", href: "/people/leave/workflow" },
          { label: "Reminders & escalation", href: "/people/leave/workflow/routing" },
          { label: "Alternative chains", href: "/people/leave/workflow/profiles" },
        ],
      },
      {
        label: "Workflow Studio",
        description:
          "Design the route a request takes, test it, then publish it.",
        href: "/governance/studio",
        icon: Workflow,
        anyOf: GOVERNANCE_VIEW,
      },
      {
        label: "Who approves for whom",
        description:
          "The officer each person answers to, and exceptions for one person.",
        href: "/governance/relationships",
        icon: Waypoints,
        anyOf: GOVERNANCE_VIEW,
      },
      {
        label: "Signing authority",
        description:
          "Who may sign what, up to which limit, and who covers for them.",
        href: "/governance/authority",
        icon: Scale,
        anyOf: GOVERNANCE_VIEW,
      },
      {
        label: "Approval policy",
        description:
          "What happens when an officer is away, has two stages, or the structure changes.",
        href: "/governance/settings",
        icon: Settings2,
        anyOf: GOVERNANCE_VIEW,
      },
    ],
  },
  {
    id: "payroll",
    label: "Payroll & Tax",
    description: "Statutory rates, filing and payroll building blocks.",
    items: [
      {
        label: "Statutory rates",
        description:
          "NIS, Class Z, PAYE income tax, Health Surcharge, minimum wage, overtime and pay rules, with a what-if calculator.",
        href: "/payroll/settings",
        icon: Percent,
        anyOf: PAYROLL_VIEW,
        tabs: [
          { label: "Overview", href: "/payroll/settings" },
          { label: "NIS classes", href: "/payroll/settings/nis" },
          { label: "NIS Class Z", href: "/payroll/settings/nis/class-z" },
          { label: "PAYE", href: "/payroll/settings/paye" },
          { label: "Health Surcharge", href: "/payroll/settings/health" },
          { label: "Minimum wage", href: "/payroll/settings/minimum-wage" },
          { label: "Overtime", href: "/payroll/settings/overtime" },
          { label: "Pay rules", href: "/payroll/settings/pay-rules" },
          { label: "Deductions by group", href: "/payroll/settings/deductions-by-group" },
          { label: "What-if", href: "/payroll/settings/what-if" },
        ],
      },
      {
        label: "Allowance types",
        description:
          "Allowances offered on contracts, and how each is treated for PAYE, NIS, Health Surcharge and TD4.",
        href: "/administration/allowances",
        icon: Tags,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Deduction & earning types",
        description:
          "The kinds of loan, garnishment, pension and recurring pay item you can give an employee.",
        href: "/payroll/settings/components",
        icon: Wallet,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Expense categories",
        description:
          "What people can claim for, the limit per claim, and when a receipt is needed.",
        href: "/payroll/settings/expense-categories",
        icon: Receipt,
        anyOf: EXPENSE_ADMIN,
      },
      {
        label: "Gratuity policy",
        description:
          "End-of-contract gratuity formula, default rate, and tax bands.",
        href: "/payroll/settings/gratuity",
        icon: Gift,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Employer & TD4 filing",
        description:
          "Your BIR, PAYE and NIS numbers, and which TD4 box each pay item goes in.",
        href: "/payroll/settings/filing",
        icon: FileSpreadsheet,
        anyOf: PAYROLL_VIEW,
        tabs: [
          { label: "Employer details", href: "/payroll/settings/filing" },
          { label: "TD4 pay items", href: "/payroll/settings/td4" },
        ],
      },
      {
        label: "Accounting export",
        description:
          "Chart-of-accounts mapping and department split for the payroll journal (QuickBooks, Xero, CSV).",
        href: "/payroll/settings/accounting",
        icon: BookOpenCheck,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Payslip appearance",
        description:
          "Watermark, print format, and the lines shown on payslips.",
        href: "/payroll/settings/payslip-appearance",
        icon: ImageIcon,
        anyOf: PAYROLL_VIEW,
      },
    ],
  },
  {
    id: "banking",
    label: "Banking & Payments",
    description: "Banks and payment files for paying employees.",
    items: [
      {
        label: "Banks & routing",
        description:
          "Every bank employees can be paid through, with routing numbers and ACH credits.",
        href: "/payroll/settings/ach/banks",
        icon: Landmark,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Salary payment files",
        description:
          "The ACH salary file and other bank file formats.",
        href: "/payroll/settings/ach",
        icon: Receipt,
        anyOf: PAYROLL_VIEW,
        tabs: [
          { label: "ACH salary file", href: "/payroll/settings/ach" },
          { label: "Bank file formats", href: "/payroll/settings/export-profiles" },
        ],
      },
    ],
  },
  {
    id: "registry",
    label: "Numbering & Registry",
    description: "Automatic record numbers, and official reference numbers.",
    items: [
      {
        label: "Reference numbers",
        description:
          "How every automatic number looks and when it restarts: employees, contracts, leave, pay runs and assets.",
        href: "/administration/numbering-sequences",
        icon: Hash,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Registry set-up",
        description:
          "Set up what you number and how the numbers look, choose who can use it, switch it on, or import an earlier register.",
        href: "/settings/registry",
        icon: BookMarked,
        anyOf: REGISTRY_SETTINGS,
      },
      {
        label: "Authorities & categories",
        description:
          "Where references are sent, such as the Board, and how they are grouped.",
        href: "/settings/registry/lists",
        icon: Landmark,
        anyOf: REGISTRY_MANAGE,
      },
    ],
  },
  {
    id: "assets",
    label: "Assets",
    description: "How assets are grouped, described and looked after.",
    items: [
      {
        label: "Asset groups & categories",
        description:
          "The teams that look after assets, and the details asked for each kind.",
        href: "/assets/setup",
        icon: Boxes,
        anyOf: ASSETS_MANAGE,
        feature: "assets",
      },
      {
        label: "Asset usage & ownership",
        description:
          "The lists for how assets are used, moved and owned.",
        href: "/assets/setup/lists",
        icon: ListChecks,
        anyOf: ASSETS_MANAGE,
        feature: "assets",
      },
      {
        label: "Inventory",
        description:
          "Stock categories, units, suppliers, the places that hold stock, and default stock levels.",
        href: "/assets/inventory/settings",
        icon: PackageOpen,
        anyOf: ["inventory.settings"],
        feature: "assets",
      },
    ],
  },
  {
    id: "notifications",
    label: "Communication",
    description: "Email, messages and the help desk.",
    items: [
      {
        label: "Email",
        description:
          "What was delivered or failed, the mail server (SMTP), and the daily digest.",
        href: "/administration/notifications/email",
        icon: Mail,
        anyOf: ADMINISTRATION_VIEW,
        tabs: [
          { label: "Delivery log", href: "/administration/notifications/email" },
          { label: "Mail server", href: "/administration/notifications/email/setup" },
          { label: "Daily digest", href: "/administration/notifications/email/digest" },
        ],
      },
      {
        label: "Phone alerts",
        description:
          "Whether people can be alerted on their phone. An alert says only that something is new, never what.",
        href: "/administration/notifications/phone",
        icon: Smartphone,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Direct messages",
        description:
          "Switch staff messages on or off and set retention. Nobody here can read conversations.",
        href: "/administration/messages",
        icon: LockKeyhole,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Help desk",
        description:
          "Response-time targets per category, when resolved requests close, and the confidential handlers.",
        href: "/settings/help-desk",
        icon: Headset,
        anyOf: ["desk.settings"],
      },
    ],
  },
  {
    id: "access",
    label: "Users & Security",
    description: "Who can sign in, what they can do, and what was changed.",
    items: [
      {
        label: "Users & roles",
        description:
          "User accounts, password resets, and what each role can see and do.",
        href: "/administration/access",
        icon: UserCog,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Access review",
        description:
          "Every 90 days: who can sign in, what they can do, and what needs a look.",
        href: "/administration/access/review",
        icon: ShieldCheck,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Replace old roles",
        description:
          "Move people off old roles, then switch those roles off.",
        href: "/administration/access/role-migration",
        icon: ArrowRightLeft,
        anyOf: ADMINISTRATION_VIEW,
        allOf: ["identity.role.manage"],
      },
      {
        label: "Who manages what",
        description:
          "Give each asset register, such as ICT, furniture or vehicles, to a department or named people.",
        href: "/assets/access",
        icon: ShieldCheck,
        anyOf: ASSETS_MANAGE,
        feature: "assets",
      },
      {
        label: "Security switches",
        description:
          "Two-step verification for everyone, and whether records can be deleted.",
        href: "/settings/security",
        icon: ToggleRight,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Audit trail",
        description:
          "Record of administrative and system changes.",
        href: "/administration/audit",
        icon: FileClock,
        anyOf: ADMINISTRATION_VIEW,
      },
    ],
  },
  {
    id: "system",
    label: "System",
    description: "Backups, health, and the app itself.",
    items: [
      {
        label: "Backups",
        description:
          "Copy the nightly backup to a USB drive or a network folder (NAS); test it and see recent backups.",
        href: "/settings/backups",
        icon: DatabaseBackup,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "System health",
        description:
          "Whether the app, virus scanner and storage are healthy, and when it was last down.",
        href: "/administration/health",
        icon: HeartPulse,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Updates",
        description:
          "Check whether a newer version of the app has been released, what it brings, and install it.",
        href: "/settings/updates",
        icon: RefreshCw,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Advanced settings",
        description:
          "Every stored value behind the pages above, to look at. Only the few without a page can be changed here.",
        href: "/administration/settings",
        icon: Settings2,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "What's new",
        description:
          "What changed in each version of the app, newest first.",
        href: "/whats-new",
        icon: Sparkles,
        anyOf: [],
        anyoneInSettings: true,
      },
    ],
  },
];

/** Union of every permission that unlocks at least one Settings item. */
export const SETTINGS_ACCESS_PERMISSIONS: readonly string[] = [
  ...new Set(
    settingsGroups.flatMap((group) => group.items.flatMap((item) => item.anyOf)),
  ),
];

export function filterSettingsGroups(viewer: {
  canAny: (...permissions: string[]) => boolean;
  isSystemAdmin: boolean;
  /** Assets switched on for the organisation; asset pages are left out when false. */
  assetsEnabled?: boolean;
}): SettingsGroup[] {
  return settingsGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!item.systemAdminOnly || viewer.isSystemAdmin) &&
          !(item.feature === "assets" && viewer.assetsEnabled === false) &&
          viewer.canAny(...(item.anyoneInSettings ? SETTINGS_ACCESS_PERMISSIONS : item.anyOf)) &&
          (item.allOf ?? []).every((permission) => viewer.canAny(permission)) &&
          !(item.hideIfAny && viewer.canAny(...item.hideIfAny)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

/** Every path an item owns: its own, its tabs', and any extra ones. */
export function settingsItemPaths(item: SettingsItem): string[] {
  return [
    ...new Set([
      settingsItemPath(item.href),
      ...(item.tabs ?? []).map((tab) => tab.href),
      ...(item.alsoOwns ?? []),
    ]),
  ];
}

/**
 * Tabs for a page that shares its Settings link with others, or null. Only
 * the tab pages themselves match, so "new" and "edit" forms stay plain.
 */
export function settingsTabsFor(
  pathname: string,
): { label: string; tabs: readonly SettingsTab[] } | null {
  for (const group of settingsGroups) {
    for (const item of group.items) {
      if (item.tabs?.some((tab) => tab.href === pathname)) {
        return { label: item.label, tabs: item.tabs };
      }
    }
  }
  return null;
}

/** Path of a catalog href, without a query string. */
export function settingsItemPath(href: string): string {
  return href.split("?")[0] ?? href;
}

/**
 * Catalog item that owns this URL. The longest path wins, so a child page
 * stays on its own item. When two items share a path, the one whose query
 * matches the address wins.
 */
export function matchSettingsItem(
  items: readonly SettingsItem[],
  pathname: string,
  search = "",
): SettingsItem | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  let best: SettingsItem | null = null;
  let bestLength = -1;
  let bestQuery = false;

  for (const item of items) {
    const query = item.href.split("?")[1] ?? "";
    const queryMatch = query
      ? [...new URLSearchParams(query).entries()].every(
          ([key, value]) => params.get(key) === value,
        )
      : false;
    for (const path of settingsItemPaths(item)) {
      if (pathname !== path && !pathname.startsWith(`${path}/`)) continue;
      if (path.length > bestLength || (path.length === bestLength && queryMatch && !bestQuery)) {
        best = item;
        bestLength = path.length;
        bestQuery = queryMatch;
      }
    }
  }

  return best;
}

/** True when this URL is the settings hub or one of its catalog pages. */
export function isSettingsRoute(pathname: string): boolean {
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return true;
  return (
    matchSettingsItem(
      settingsGroups.flatMap((group) => group.items),
      pathname,
    ) !== null
  );
}
