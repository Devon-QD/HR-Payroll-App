import {
  matchNavItemPrefix,
  navigationConfig,
  type NavItem,
} from "@/src/config/navigation.config";

export type BreadcrumbCrumb = {
  label: string;
  href: string;
  current: boolean;
};

const STATIC_SEGMENT_LABELS: Record<string, string> = {
  "whats-new": "What's new",
  "sign-off": "Sign-off",
  access: "Users & roles",
  ach: "ACH",
  allowances: "Allowances",
  amend: "Amend",
  renew: "Renew",
  banks: "Banks & routing",
  security: "Security switches",
  receive: "Bulk receive",
  appearance: "Branding & sign-in page",
  appraisals: "Appraisals",
  assignments: "Assignments",
  assets: "Assets",
  audit: "Audit trail",
  balances: "Balances",
  "by-tag": "Scan for a verification",
  verifications: "Verification",
  chart: "Chart",
  close: "Close",
  contracts: "Contracts",
  credentials: "Credentials",
  departments: "Departments",
  documents: "Documents",
  edit: "Edit",
  employees: "Employees",
  "export-profiles": "Bank file formats",
  expiring: "Expiring",
  "job-description": "Job description",
  "job-descriptions": "Job descriptions",
  leave: "Leave",
  me: "My Profile",
  missing: "Missing documents",
  new: "New",
  notifications: "Notifications",
  "numbering-sequences": "Reference numbers",
  organization: "Organization",
  payroll: "Payroll",
  paysheet: "Paysheet",
  payslip: "Payslip",
  payslips: "Payslips",
  people: "People & HR",
  board: "Board",
  positions: "Positions",
  print: "Print",
  runs: "Runs",
  qualifications: "Qualifications",
  reporting: "Reporting lines",
  reports: "Reports",
  roles: "Roles",
  settings: "Settings",
  structure: "Organization",
  governance: "Governance",
  studio: "Workflow Studio",
  sources: "Policy sources",
  simulator: "Try a leave policy",
  "team-documents": "Team documents",
  training: "Training",
  types: "Types",
  users: "Users",
  workflow: "Workflow",
  email: "Email",
  paye: "PAYE",
  nis: "NIS",
  td4: "TD4",
  "class-z": "Class Z",
  health: "Health Surcharge",
  templates: "Letter templates",
  headcount: "Headcount",
  "starters-leavers": "Starters & leavers",
  "contract-type-mix": "Contract type mix",
  inventory: "Inventory",
  units: "Units",
  suppliers: "Suppliers",
  "stock-locations": "Stock locations",
  levels: "Stock levels",
  fields: "Custom fields",
  movements: "Movements",
};

/** When an opaque id follows this segment, use this label for the id crumb. */
const ENTITY_LABEL_BY_PARENT: Record<string, string> = {
  "final-pay": "Final pay",
  items: "Item",
  movements: "Movement",
  stocktakes: "Stocktake",
  requests: "Request",
  allowances: "Allowance",
  appraisals: "Appraisal",
  assets: "Asset",
  verifications: "Campaign",
  contracts: "Contract",
  departments: "Department",
  documents: "Document",
  employees: "Employee",
  credentials: "Credential",
  "job-changes": "Job change",
  "job-descriptions": "Job description",
  leave: "Request",
  absences: "Absence notice",
  positions: "Position",
  "probation-reviews": "Probation review",
  duty: "Duty forms",
  renew: "Add new copy",
  policies: "Policy",
  sources: "Source",
  cases: "Case",
  qualifications: "Qualification",
  /** Messages → a help request (/messages/r/<id>). */
  r: "Request",
  roles: "Role",
  runs: "Pay run",
  templates: "Template",
  training: "Training record",
  types: "Leave type",
  users: "User",
};

/** Prefer contextual labels for create/new routes. */
const NEW_LABEL_BY_PARENT: Record<string, string> = {
  items: "New item",
  allowances: "New allowance",
  appraisals: "New appraisal",
  assets: "New asset",
  assignments: "Change position",
  contracts: "New contract",
  credentials: "New credential",
  departments: "New department",
  documents: "New document",
  employees: "Add person",
  board: "New board member",
  "job-descriptions": "New job description",
  leave: "Request leave",
  absences: "Report an absence",
  positions: "New position",
  qualifications: "New qualification",
  r: "Request help",
  roles: "New role",
  runs: "New period",
  templates: "New template",
  training: "New training record",
};

/** Segments that are route folders and should not appear as their own crumb. */
const HIDDEN_SEGMENTS = new Set([
  "positions",
  "departments",
  "employees",
  "job-descriptions",
  "roles",
  "users",
  "allowances",
  "r",
]);

/** Full-path labels that override the generic segment label. */
const PATH_LABELS: Record<string, string> = {
  "/payroll/final-pay": "Leavers",
  "/assets/overview": "Overview",
  "/assets/attention": "Needs attention",
  "/assets/people": "People and usage",
  "/assets/activity": "Activity",
  "/assets/access": "Who manages what",
  "/assets/setup/missing": "Missing details",
  "/assets/inventory/settings/kits": "Starter kits",
  "/assets/add": "Add",
  "/assets/count": "Counts",
  "/assets/settings": "Setup",
  "/assets/list": "Add a list of assets",
  "/assets/inventory/items/list": "Add a list of items",
  "/assets/inventory/orders": "On order",
  "/assets/inventory/receive": "Receive stock",
  "/assets/inventory/quick": "Quick issue and receive",
  "/assets/inventory/issue": "Issue stock",
  "/assets/inventory/transfer": "Move stock",
  "/assets/inventory/return": "Take back stock",
  "/assets/inventory/correct": "Correct stock",
  "/assets/inventory/stocktakes": "Stocktakes",
  "/assets/inventory/requests": "Stock requests",
  "/assets/inventory/requests/new": "Ask for stock",
  "/administration/settings": "Advanced settings",
  "/governance/people": "People and access",
  "/governance/settings": "Approval policy",
  "/people/leave/types": "Leave types",
  "/people/leave/studio": "Leave Policy Studio",
  "/people/leave/profiles": "Employment profiles",
  "/people/employees/import": "Import people",
  "/people/lifecycle": "People lifecycle",
  "/people/lifecycle/templates": "Joining & leaving tasks",
  "/appraisals/templates": "Appraisal templates",
  "/announcements/work-locations": "Where people work",
  "/people/leave/cover": "Leave cover limits",
  "/payroll/settings/expense-categories": "Expense categories",
  "/administration/notifications/email/digest": "Daily digest",
  "/people/leave/absences": "Absence notices",
  "/me/leave/absent": "Report an absence",
  "/people/leave/holidays": "Public holidays",
  "/people/leave/year": "Leave year",
  "/people/leave/visibility": "Who sees whose leave",
  "/people/leave/duty": "Duty forms",
  "/people/leave/absence-patterns": "Absence patterns",
  "/people/leave/workflow": "Leave approval options",
  "/people/leave/workflow/routing": "Reminders & escalation",
  "/people/leave/workflow/profiles": "Alternative chains",
  "/settings/approvals": "Approval routes",
  "/settings/employment": "Employment setup",
  "/settings/registry": "Registry set-up",
  "/settings/setup": "Get set up",
  "/administration/organization": "Company profile",
  "/administration/notifications/email/setup": "Mail server",
  "/administration/access/role-migration": "Replace old roles",
  "/people/leave/calendar": "Who’s Out",
  "/people/leave/balances": "Balances",
  "/people/leave/sick-cases": "Sick leave cases",
  "/payroll/settings": "Payroll settings",
  "/payroll/settings/ach": "ACH salary file",
  "/payroll/settings/components": "Deduction & earning types",
  "/payroll/settings/filing": "Employer details",
  "/payroll/settings/td4": "TD4 pay items",
  "/payroll/settings/payslip-appearance": "Payslip appearance",
  "/payroll/board": "Board members",
  /** Align Me employee-file tab with People sibling naming. */
  "/me/documents": "Employee file",
};

/** Intermediate paths with no page of their own. */
const HIDDEN_PATHS = new Set(["/administration/notifications", "/announcements/policies"]);
const isHiddenPath = (href: string) =>
  HIDDEN_PATHS.has(href) ||
  /^\/announcements\/policies\/[^/]+\/record$/.test(href) ||
  // No list page of their own: the record they belong to comes before them.
  /^\/people\/employees\/[^/]+\/job-changes$/.test(href) ||
  href === "/me/probation-reviews" ||
  href === "/me/duty" ||
  /^\/me\/renew(\/[^/]+)?$/.test(href);

/**
 * People-module section hubs — AppHeader crumbs stay off; PeoplePageHeader
 * + hamburger already identify the section (avoid stacking "Leave" crumb + h1).
 */
const PEOPLE_SECTION_HUBS = new Set([
  "/people/leave",
  "/people/documents",
  "/people/structure",
  "/people/lifecycle",
  "/people/team",
  "/people/team-documents",
]);

/**
 * Me tab roots — identity + MeProfileTabs own the section; AppHeader crumbs off.
 */
const ME_TAB_HUBS = new Set([
  "/me",
  "/me/team",
  "/me/leave",
  "/me/documents",
  "/me/contracts",
  "/me/assets",
  "/me/payslips",
  "/me/gratuity",
  "/me/job-description",
  "/me/qualifications",
]);

/**
 * Leave config lives under Settings catalog SoT (URLs remain /people/leave/*).
 */
function isLeaveConfigPath(pathname: string): boolean {
  return (
    pathname.startsWith("/people/leave/types") ||
    pathname.startsWith("/people/leave/holidays") ||
    pathname.startsWith("/people/leave/year") ||
    pathname.startsWith("/people/leave/visibility") ||
    pathname.startsWith("/people/leave/cover") ||
    pathname.startsWith("/people/leave/duty") ||
    pathname.startsWith("/people/leave/absence-patterns") ||
    pathname.startsWith("/people/leave/workflow")
  );
}

/**
 * Payroll settings live under Settings catalog SoT (URLs remain /payroll/settings*).
 */
function isPayrollSettingsPath(pathname: string): boolean {
  return (
    pathname === "/payroll/settings" ||
    pathname.startsWith("/payroll/settings/")
  );
}

/**
 * PayrollNav list hubs — AppHeader crumbs stay off; Payroll / {child}
 * identity + PayrollNav already identify the section (same pattern as Me tabs).
 * `/payroll/settings*` is Settings chrome (crumbs on), not a PayrollNav hub.
 */
const PAYROLL_LIST_HUBS = new Set([
  "/payroll",
  "/payroll/runs",
  "/payroll/salaries",
  "/payroll/board",
  "/payroll/gratuity",
  "/payroll/final-pay",
  "/payroll/calculator",
]);

const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^c[a-z0-9]{20,}$|^[a-z0-9]{20,}$/i;

function isIdSegment(segment: string): boolean {
  return ID_PATTERN.test(segment);
}

function titleCaseSegment(segment: string): string {
  return segment
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function labelForSegment(
  segment: string,
  parentSegment: string | undefined,
): string {
  if (segment === "new" && parentSegment) {
    return NEW_LABEL_BY_PARENT[parentSegment] ?? "New";
  }

  if (isIdSegment(segment) && parentSegment) {
    return (
      ENTITY_LABEL_BY_PARENT[parentSegment] ?? titleCaseSegment(parentSegment)
    );
  }

  return STATIC_SEGMENT_LABELS[segment] ?? titleCaseSegment(segment);
}

function resolveNavRoot(
  pathname: string,
): { item: NavItem; prefix: string } | null {
  const items = navigationConfig.flatMap((section) => section.items);

  // Keep all /people/* routes under the People root so nested modules
  // (leave, documents, structure) share People breadcrumbs.
  if (pathname === "/people" || pathname.startsWith("/people/")) {
    const peopleItem = items.find((item) => item.href === "/people");
    if (peopleItem) {
      return { item: peopleItem, prefix: "/people" };
    }
  }

  const match = items
    .flatMap((item) => {
      const prefix = matchNavItemPrefix(item, pathname);
      return prefix ? [{ item, prefix }] : [];
    })
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];

  return match ?? null;
}

export type ResolveBreadcrumbOptions = {
  /** Path → label overrides from loaders (e.g. pay-run id → run number). */
  labelOverrides?: Readonly<Record<string, string>>;
};

function labelForHref(
  href: string,
  segment: string,
  parentSegment: string | undefined,
  labelOverrides?: Readonly<Record<string, string>>,
): string {
  return (
    labelOverrides?.[href] ??
    PATH_LABELS[href] ??
    labelForSegment(segment, parentSegment)
  );
}

/**
 * Settings catalog destinations that keep module URLs but root the AppHeader
 * trail under Settings (catalog SoT).
 */
function buildSettingsRootedCrumbs(
  pathname: string,
  options: {
    skipPrefixSegments: number;
    insertAfterSettings?: { label: string; href: string };
    labelOverrides?: Readonly<Record<string, string>>;
  },
): BreadcrumbCrumb[] {
  const { skipPrefixSegments, insertAfterSettings, labelOverrides } = options;
  const crumbs: BreadcrumbCrumb[] = [
    { label: "Dashboard", href: "/", current: false },
    { label: "Settings", href: "/settings", current: false },
  ];

  if (insertAfterSettings) {
    const isHub = pathname === insertAfterSettings.href;
    crumbs.push({
      label: insertAfterSettings.label,
      href: insertAfterSettings.href,
      current: isHub,
    });
    if (isHub) {
      return crumbs;
    }
  }

  const segments = pathname.split("/").filter(Boolean);
  let index = skipPrefixSegments;
  let lastVisibleHref = crumbs[crumbs.length - 1]?.href ?? "/settings";

  while (index < segments.length) {
    const segment = segments[index];
    const parentSegment = index > 0 ? segments[index - 1] : undefined;
    const href = `/${segments.slice(0, index + 1).join("/")}`;
    const isLast = index === segments.length - 1;
    const label = labelForHref(href, segment, parentSegment, labelOverrides);
    crumbs.push({ label, href, current: isLast });
    lastVisibleHref = href;
    index += 1;
  }

  for (const crumb of crumbs) {
    crumb.current = crumb.href === lastVisibleHref || crumb.href === pathname;
  }
  const last = crumbs[crumbs.length - 1];
  if (last) {
    last.current = true;
    last.href = pathname;
  }
  return crumbs;
}

/**
 * Builds a breadcrumb trail from the pathname using nav roots and
 * known nested route segments. Opaque ids become contextual entity labels.
 */
export function resolveBreadcrumb(
  pathname: string,
  options?: ResolveBreadcrumbOptions,
): BreadcrumbCrumb[] {
  const labelOverrides = options?.labelOverrides;

  if (pathname === "/" || pathname === "") {
    return [{ label: "Dashboard", href: "/", current: true }];
  }

  // Leave config → Settings › … (catalog SoT; URLs stay under /people/leave/*).
  if (isLeaveConfigPath(pathname)) {
    return buildSettingsRootedCrumbs(pathname, {
      skipPrefixSegments: 2,
      labelOverrides,
    });
  }

  // Payroll settings → Settings › … (catalog SoT; URLs stay under /payroll/settings*).
  if (isPayrollSettingsPath(pathname)) {
    return buildSettingsRootedCrumbs(pathname, {
      skipPrefixSegments: 2,
      // Keep "Payroll settings" as the section crumb under Settings.
      insertAfterSettings: {
        label: "Payroll settings",
        href: "/payroll/settings",
      },
      labelOverrides,
    });
  }

  const segments = pathname.split("/").filter(Boolean);
  const crumbs: BreadcrumbCrumb[] = [
    { label: "Dashboard", href: "/", current: false },
  ];

  const resolvedRoot = resolveNavRoot(pathname);
  const navRoot = resolvedRoot?.item ?? null;

  let index = 0;

  if (resolvedRoot) {
    const rootSegments = resolvedRoot.prefix.split("/").filter(Boolean);
    crumbs.push({
      label: resolvedRoot.item.title,
      href: resolvedRoot.item.href,
      current: pathname === resolvedRoot.item.href,
    });
    index = rootSegments.length;
  }

  let lastVisibleHref = crumbs[crumbs.length - 1]?.href ?? "/";

  while (index < segments.length) {
    const segment = segments[index];
    const parentSegment = index > 0 ? segments[index - 1] : undefined;
    const href = `/${segments.slice(0, index + 1).join("/")}`;
    const isLast = index === segments.length - 1;

    if ((HIDDEN_SEGMENTS.has(segment) || isHiddenPath(href)) && !isLast) {
      index += 1;
      continue;
    }

    // Skip repeating the nav root title (e.g. /people already added as People)
    if (
      navRoot &&
      href === navRoot.href &&
      crumbs.some((crumb) => crumb.href === navRoot.href)
    ) {
      index += 1;
      continue;
    }

    const label = labelForHref(href, segment, parentSegment, labelOverrides);

    crumbs.push({
      label,
      href,
      current: isLast,
    });

    lastVisibleHref = href;
    index += 1;
  }

  // Ensure the final crumb is marked current and previous are not
  if (crumbs.length > 0) {
    for (const crumb of crumbs) {
      crumb.current = crumb.href === lastVisibleHref || crumb.href === pathname;
    }

    const last = crumbs[crumbs.length - 1];
    if (last) {
      last.current = true;
      last.href = pathname;
    }
  }

  return crumbs;
}

/**
 * App-header breadcrumbs are redundant when the sidebar + page title
 * already identify the module. Only show them for nested routes.
 * Settings catalog destinations always show crumbs (`Settings › …`).
 */
export function shouldShowAppBreadcrumbs(crumbs: BreadcrumbCrumb[]): boolean {
  const beyondHome = crumbs.filter((crumb) => crumb.href !== "/");
  if (beyondHome.length < 2) {
    return false;
  }
  const current = beyondHome[beyondHome.length - 1];
  if (
    current &&
    (PEOPLE_SECTION_HUBS.has(current.href) ||
      ME_TAB_HUBS.has(current.href) ||
      PAYROLL_LIST_HUBS.has(current.href))
  ) {
    return false;
  }
  return true;
}

/**
 * Drop the Dashboard root. The full trail is kept (record names included);
 * the header collapses middle levels responsively (`collapseCrumbs`).
 */
export function simplifyAppBreadcrumbs(
  crumbs: BreadcrumbCrumb[],
): BreadcrumbCrumb[] {
  const withoutHome = crumbs.filter((crumb) => crumb.href !== "/");

  return withoutHome.map((crumb, index) => ({
    ...crumb,
    current: index === withoutHome.length - 1,
  }));
}

/**
 * Crumbs for the app top bar. Full trail where it adds context; on section
 * hubs (whose page title already names the tab) just the section, so the top
 * bar always says where you are instead of sitting empty.
 */
export function resolveHeaderCrumbs(
  crumbs: BreadcrumbCrumb[],
): BreadcrumbCrumb[] {
  if (shouldShowAppBreadcrumbs(crumbs)) {
    return simplifyAppBreadcrumbs(crumbs);
  }

  const section = crumbs.find((crumb) => crumb.href !== "/");
  return section ? [{ ...section, current: true }] : [];
}

/**
 * Pages whose access differs from their nav root (most specific prefix
 * wins). Must match the page guards; nav roots come from navigation.config.
 */
const CRUMB_ACCESS_OVERRIDES: Record<string, readonly string[]> = {
  "/people/leave": ["leave.request", "leave.approve", "leave.manage"],
  "/people/documents": ["people.manage"],
  "/administration": ["administration.view"],
};

/**
 * Permissions that open `href` (any one is enough), or `null` when any
 * signed-in user may open it. Used to render inaccessible parents as text.
 */
export function crumbRequiredPermissions(
  href: string,
): readonly string[] | null {
  const candidates: { prefix: string; anyOf: readonly string[] }[] = [
    ...Object.entries(CRUMB_ACCESS_OVERRIDES).map(([prefix, anyOf]) => ({
      prefix,
      anyOf,
    })),
    ...navigationConfig
      .flatMap((section) => section.items)
      .filter((item) => item.href !== "/" && item.anyOf?.length)
      .map((item) => ({
        prefix: item.matchPrefix ?? item.href,
        anyOf: item.anyOf ?? [],
      })),
  ];

  const match = candidates
    .filter(
      ({ prefix }) => href === prefix || href.startsWith(`${prefix}/`),
    )
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];

  return match ? match.anyOf : null;
}

export type HeaderCrumb = BreadcrumbCrumb & {
  /** False when the viewer can't open the page: render as plain text. */
  linkable: boolean;
};

/** Marks crumbs the viewer may open. The current crumb is never a link. */
export function withCrumbAccess(
  crumbs: BreadcrumbCrumb[],
  canAny: (...permissions: string[]) => boolean,
): HeaderCrumb[] {
  return crumbs.map((crumb) => {
    const required = crumbRequiredPermissions(crumb.href);
    return {
      ...crumb,
      linkable: !crumb.current && (!required || canAny(...required)),
    };
  });
}

/**
 * Responsive trail: keeps the first crumb and the last `keepTail` crumbs;
 * anything in between goes into an overflow ("…") menu.
 */
export function collapseCrumbs<T extends BreadcrumbCrumb>(
  crumbs: T[],
  keepTail = 2,
): { head: T[]; hidden: T[]; tail: T[] } {
  if (crumbs.length <= keepTail + 1) {
    return { head: crumbs.slice(0, Math.max(0, crumbs.length - keepTail)), hidden: [], tail: crumbs.slice(-keepTail) };
  }
  return {
    head: crumbs.slice(0, 1),
    hidden: crumbs.slice(1, crumbs.length - keepTail),
    tail: crumbs.slice(-keepTail),
  };
}

/** Nearest crumb above the current page — the mobile "‹ parent" link. */
export function parentCrumb<T extends BreadcrumbCrumb>(crumbs: T[]): T | null {
  return crumbs.length >= 2 ? crumbs[crumbs.length - 2]! : null;
}
