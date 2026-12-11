import type { LucideIcon } from "lucide-react";
import {
  ArrowRightLeft,
  BookMarked,
  FolderInput,
  BookOpenCheck,
  Banknote,
  Building2,
  CalendarDays,
  Eye,
  ClipboardList,
  FileClock,
  FileSpreadsheet,
  FileText,
  Gift,
  Hash,
  Headset,
  HeartPulse,
  ImageIcon,
  KeyRound,
  Landmark,
  Layers,
  LockKeyhole,
  Mail,
  MailCheck,
  Network,
  Palette,
  Receipt,
  Route,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  Tags,
  DatabaseBackup,
  Trash2,
  UserCog,
  Wallet,
  Workflow,
} from "lucide-react";

import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";

export type SettingsGroupId =
  | "organization"
  | "workflows"
  | "registry"
  | "people"
  | "leave"
  | "payroll"
  | "banking"
  | "notifications"
  | "access"
  | "system"
  | "about";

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
};

export type SettingsGroup = {
  id: SettingsGroupId;
  label: string;
  description: string;
  items: readonly SettingsItem[];
};

const ADMINISTRATION_VIEW = ["administration.view"] as const;
const PAYROLL_VIEW = PAYROLL_VIEW_CAPABILITIES;
const LEAVE_MANAGE = ["leave.manage"] as const;
const REGISTRY_MANAGE = ["registry.manage"] as const;
const REGISTRY_SETTINGS = ["registry.manage", "registry.numbering.manage"] as const;
const PEOPLE_MANAGE = ["people.manage"] as const;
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
    label: "Organization",
    description: "Who you are and how records are numbered.",
    items: [
      {
        label: "Company profile",
        description:
          "Legal name, contacts, time zone, currency, and date format. Also used in the sidebar and emails.",
        href: "/administration/organization",
        icon: Building2,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Appearance",
        description:
          "The organisation's colour theme. Everyone sees the same light theme.",
        href: "/administration/appearance",
        icon: Palette,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Reference numbers",
        description:
          "Prefixes, counters, and reset rules for auto-generated record numbers.",
        href: "/administration/numbering-sequences",
        icon: Hash,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Departments & positions",
        description:
          "Organization structure and reporting lines, managed in People.",
        href: "/people/structure",
        icon: Network,
        anyOf: PEOPLE_MANAGE,
      },
    ],
  },
  {
    id: "workflows",
    label: "Workflows & Approvals",
    description: "Who approves, signs and acknowledges what, across the app.",
    items: [
      {
        label: "Approval policies",
        description:
          "Every approval and sign-off route in one place, with health checks for gaps and risks.",
        href: "/settings/approvals",
        icon: ShieldCheck,
        anyOf: APPROVAL_POLICIES_VIEW,
      },
      {
        label: "Leave approval & forfeiture",
        description:
          "Approval chain, final approver, and carry-over / forfeiture rules.",
        href: "/people/leave/workflow",
        icon: Route,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave approval routing",
        description:
          "Workflow engine mode, reminders and escalation, delegations and person approver overrides.",
        href: "/people/leave/workflow/routing",
        icon: Route,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave workflow profiles",
        description:
          "Named pipeline sets for employees who need a different chain than org defaults.",
        href: "/people/leave/workflow/profiles",
        icon: Route,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Contract approval workflow",
        description:
          "Who reviews and approves new and changed employment contracts.",
        href: "/contracts/workflow",
        icon: Workflow,
        anyOf: CONTRACTS_MANAGE,
      },
    ],
  },
  {
    id: "registry",
    label: "Registry & Numbering",
    description:
      "Official reference numbers: what can be numbered, how numbers look, and who issues them.",
    items: [
      {
        label: "Registry",
        description: "Set up what you number and how the numbers look, choose who can use it, and switch it on.",
        href: "/settings/registry",
        icon: BookMarked,
        anyOf: REGISTRY_SETTINGS,
      },
      {
        label: "Destinations & categories",
        description: "Where references are sent, such as the Board, and how they are grouped.",
        href: "/settings/registry/lists",
        icon: Landmark,
        anyOf: REGISTRY_MANAGE,
      },
      {
        label: "Import an earlier register",
        description: "Bring in references issued by hand or in another system, exactly as they were.",
        href: "/settings/registry/import",
        icon: FolderInput,
        anyOf: REGISTRY_MANAGE,
      },
    ],
  },
  {
    id: "people",
    label: "People & HR",
    description: "Catalogs and workflows used on employee records.",
    items: [
      {
        label: "Employment configuration",
        description:
          "Operating model, employment models, fields, overview layouts, register views and numbering.",
        href: "/settings/employment",
        icon: Settings2,
        anyOf: ["employment_config.view", "employment_config.manage"],
      },
      {
        label: "Allowance categories",
        description:
          "Allowance types offered when writing employment contracts.",
        href: "/administration/allowances",
        icon: Tags,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Letter templates",
        description: "Standard letters generated for employees.",
        href: "/people/documents/templates",
        icon: FileText,
        anyOf: PEOPLE_MANAGE,
      },
      {
        label: "Job description library",
        description: "Catalog of job descriptions attached to positions.",
        href: "/people/structure/job-descriptions",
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
        label: "Leave types",
        description:
          "Leave categories, balance rules, and supporting-document requirements.",
        href: "/people/leave/types",
        icon: Layers,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Leave year",
        description:
          "Calendar year, each employee's anniversary, or the contract period.",
        href: "/people/leave/year",
        icon: CalendarDays,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Public holidays",
        description: "Days excluded when counting leave.",
        href: "/people/leave/holidays",
        icon: CalendarDays,
        anyOf: LEAVE_MANAGE,
      },
      {
        label: "Who's Out visibility",
        description: "Who can see whose leave on the Who's Out calendar.",
        href: "/people/leave/visibility",
        icon: Eye,
        anyOf: LEAVE_MANAGE,
      },
    ],
  },
  {
    id: "payroll",
    label: "Payroll & Tax",
    description: "Statutory rates and payroll building blocks.",
    items: [
      {
        label: "Statutory overview",
        description:
          "Current NIS, PAYE, Health Surcharge, and gratuity settings at a glance with sample calculations.",
        href: "/payroll/settings",
        icon: Settings2,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Employer filing details",
        description:
          "Your BIR number, PAYE account and NIS registration for the TD4 file and NIS monthly return.",
        href: "/payroll/settings/filing",
        icon: Landmark,
        anyOf: PAYROLL_VIEW,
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
        label: "TD4 pay items",
        description:
          "Which TD4 field each pay item (salary, allowances, bonuses) is reported in.",
        href: "/payroll/settings/td4",
        icon: FileSpreadsheet,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "NIS contribution classes",
        description:
          "Weekly NIS amounts by earnings class, versioned by effective date.",
        href: "/payroll/settings/nis",
        icon: Shield,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "NIS Class Z & eligibility",
        description: "Class Z rates and age / earnings eligibility thresholds.",
        href: "/payroll/settings/nis/class-z",
        icon: ShieldCheck,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Income tax (PAYE)",
        description: "Personal allowance and income tax brackets.",
        href: "/payroll/settings/paye",
        icon: Landmark,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Health Surcharge",
        description: "Weekly Health Surcharge amounts by earnings tier.",
        href: "/payroll/settings/health",
        icon: HeartPulse,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Gratuity policy",
        description: "End-of-contract gratuity formula, default rate, and tax bands.",
        href: "/payroll/settings/gratuity",
        icon: Gift,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Recurring deductions & earnings",
        description:
          "Loans, garnishments, pensions, and recurring pay items assigned to employees.",
        href: "/payroll/settings/components",
        icon: Wallet,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Payslip appearance",
        description: "Watermark shown behind payslip content.",
        href: "/payroll/settings/payslip-appearance",
        icon: ImageIcon,
        anyOf: PAYROLL_VIEW,
      },
    ],
  },
  {
    id: "banking",
    label: "Banking & Payments",
    description: "Banks and payment file formats for paying employees.",
    items: [
      {
        label: "Banks",
        description: "Bank directory used for employee pay destinations.",
        href: "/payroll/settings/institutions",
        icon: Landmark,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "ACH bank routing",
        description: "Routing numbers for domestic ACH salary credits.",
        href: "/payroll/settings/ach/banks",
        icon: Banknote,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "ACH salary file format",
        description: "Salary file layout, export options, and the ACH on/off switch.",
        href: "/payroll/settings/ach",
        icon: Receipt,
        anyOf: PAYROLL_VIEW,
      },
      {
        label: "Payment file formats",
        description: "Bank export profiles: manual register, FCB, NACHA, and CSV.",
        href: "/payroll/settings/export-profiles",
        icon: FileSpreadsheet,
        anyOf: PAYROLL_VIEW,
      },
    ],
  },
  {
    id: "notifications",
    label: "Notifications",
    description: "How the system sends email.",
    items: [
      {
        label: "Outgoing email (SMTP)",
        description: "Mail server used to send system emails and payslips.",
        href: "/administration/notifications/email/setup",
        icon: Mail,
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
    label: "Users & Access",
    description: "Who can sign in and what they can do.",
    items: [
      {
        label: "Users",
        description: "User accounts, assigned roles, and password resets.",
        href: "/administration/access?tab=users",
        icon: UserCog,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Roles & permissions",
        description: "What each role can see and do.",
        href: "/administration/access?tab=roles",
        icon: KeyRound,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Access review",
        description: "Every 90 days: who can sign in, what they can do, and what needs a look.",
        href: "/administration/access/review",
        icon: ShieldCheck,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Role migration",
        description:
          "Review and approve new catalogue roles; retire legacy roles.",
        href: "/administration/access/role-migration",
        icon: ArrowRightLeft,
        anyOf: ADMINISTRATION_VIEW,
        allOf: ["identity.role.manage"],
      },
    ],
  },
  {
    id: "system",
    label: "System",
    description: "Logs, raw configuration, and maintenance tools.",
    items: [
      {
        label: "Advanced settings",
        description:
          "Raw key/value configuration for advanced use. Prefer the dedicated pages above.",
        href: "/administration/settings",
        icon: Settings2,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Email delivery log",
        description: "Outgoing email queue, delivery status, and test messages.",
        href: "/administration/notifications/email",
        icon: MailCheck,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "System health",
        description: "Whether the app, virus scanner and storage are healthy, and when it was last down.",
        href: "/administration/health",
        icon: HeartPulse,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Backups",
        description: "Copy the nightly backup to a USB drive or a network folder (NAS); test it and see recent backups.",
        href: "/settings/backups",
        icon: DatabaseBackup,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Two-step verification",
        description: "On normally; switch off for the whole site while testing so nobody is asked for a code.",
        href: "/settings/two-step-verification",
        icon: ShieldCheck,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Deleting records",
        description: "On while testing; switch off when you go live so nothing can be deleted.",
        href: "/settings/deletion",
        icon: Trash2,
        anyOf: ADMINISTRATION_VIEW,
      },
      {
        label: "Audit trail",
        description: "Record of administrative and system changes.",
        href: "/administration/audit",
        icon: FileClock,
        anyOf: ADMINISTRATION_VIEW,
      },
    ],
  },
  {
    id: "about",
    label: "About",
    description: "This app's versions and what changed in each.",
    items: [
      {
        label: "What's new",
        description: "What changed in each version of the app, newest first.",
        href: "/settings/changelog",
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
}): SettingsGroup[] {
  return settingsGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!item.systemAdminOnly || viewer.isSystemAdmin) &&
          viewer.canAny(...(item.anyoneInSettings ? SETTINGS_ACCESS_PERMISSIONS : item.anyOf)) &&
          (item.allOf ?? []).every((permission) => viewer.canAny(permission)),
      ),
    }))
    .filter((group) => group.items.length > 0);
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
    const path = settingsItemPath(item.href);
    const query = item.href.split("?")[1] ?? "";
    if (!path) continue;
    const matches = pathname === path || pathname.startsWith(`${path}/`);
    if (!matches) continue;

    const queryMatch = query
      ? [...new URLSearchParams(query).entries()].every(
          ([key, value]) => params.get(key) === value,
        )
      : false;

    if (path.length > bestLength || (path.length === bestLength && queryMatch && !bestQuery)) {
      best = item;
      bestLength = path.length;
      bestQuery = queryMatch;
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
