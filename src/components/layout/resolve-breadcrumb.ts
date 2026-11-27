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
  access: "Users and roles",
  ach: "ACH",
  allowances: "Allowances",
  amend: "Amend",
  renew: "Renew",
  banks: "Banks & routing",
  receive: "Bulk receive",
  appraisals: "Appraisals",
  assignments: "Assignments",
  assets: "Assets",
  audit: "Audit trail",
  balances: "Balances",
  chart: "Chart",
  close: "Close",
  contracts: "Contracts",
  credentials: "Credentials",
  departments: "Departments",
  documents: "Documents",
  edit: "Edit",
  employees: "Employees",
  "export-profiles": "Export profiles",
  expiring: "Expiring",
  institutions: "Financial institutions",
  "job-description": "Job description",
  "job-descriptions": "Job descriptions",
  leave: "Leave",
  me: "My Profile",
  missing: "Missing documents",
  new: "New",
  notifications: "Notifications",
  "numbering-sequences": "Numbering sequences",
  organization: "Organization",
  payroll: "Payroll",
  paysheet: "Paysheet",
  payslip: "Payslip",
  payslips: "Payslips",
  people: "Employees",
  board: "Board",
  positions: "Positions",
  print: "Print",
  runs: "Pay runs",
  qualifications: "Qualifications",
  reporting: "Reporting lines",
  reports: "Reports",
  roles: "Roles",
  settings: "Settings",
  structure: "Organization",
  "team-documents": "Team documents",
  training: "Training",
  types: "Types",
  users: "Users",
  workflow: "Workflow",
  email: "System email",
  paye: "PAYE",
  nis: "NIS",
  "class-z": "Class Z",
  health: "Health Surcharge",
  templates: "Letter templates",
};

/** When an opaque id follows this segment, use this label for the id crumb. */
const ENTITY_LABEL_BY_PARENT: Record<string, string> = {
  allowances: "Allowance",
  appraisals: "Appraisal",
  assets: "Asset",
  contracts: "Contract",
  departments: "Department",
  documents: "Document",
  employees: "Employee",
  credentials: "Credential",
  "job-descriptions": "Job description",
  leave: "Request",
  positions: "Position",
  qualifications: "Qualification",
  roles: "Role",
  training: "Training record",
  users: "User",
};

/** Prefer contextual labels for create/new routes. */
const NEW_LABEL_BY_PARENT: Record<string, string> = {
  allowances: "New allowance",
  appraisals: "New appraisal",
  assets: "New asset",
  assignments: "New assignment",
  contracts: "New contract",
  credentials: "New credential",
  departments: "New department",
  documents: "New document",
  employees: "New person",
  board: "New board member",
  "job-descriptions": "New job description",
  leave: "Request leave",
  positions: "New position",
  qualifications: "New qualification",
  roles: "New role",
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
]);

/** Full-path labels that override the generic segment label. */
const PATH_LABELS: Record<string, string> = {
  "/administration/settings": "Advanced settings",
};

/** Intermediate paths with no page of their own. */
const HIDDEN_PATHS = new Set(["/administration/notifications"]);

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

  // Keep all /people/* routes under the Employees root so nested modules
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

/**
 * Builds a breadcrumb trail from the pathname using nav roots and
 * known nested route segments. Opaque ids become contextual entity labels.
 */
export function resolveBreadcrumb(pathname: string): BreadcrumbCrumb[] {
  if (pathname === "/" || pathname === "") {
    return [{ label: "Dashboard", href: "/", current: true }];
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

    if ((HIDDEN_SEGMENTS.has(segment) || HIDDEN_PATHS.has(href)) && !isLast) {
      index += 1;
      continue;
    }

    // Skip repeating the nav root title (e.g. /people already added as Employees)
    if (
      navRoot &&
      href === navRoot.href &&
      crumbs.some((crumb) => crumb.href === navRoot.href)
    ) {
      index += 1;
      continue;
    }

    const label = PATH_LABELS[href] ?? labelForSegment(segment, parentSegment);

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
 */
export function shouldShowAppBreadcrumbs(crumbs: BreadcrumbCrumb[]): boolean {
  const beyondHome = crumbs.filter((crumb) => crumb.href !== "/");
  return beyondHome.length >= 2;
}

/**
 * Drop the Dashboard root and keep at most three crumbs so trails
 * stay short (parent context + current page).
 */
export function simplifyAppBreadcrumbs(
  crumbs: BreadcrumbCrumb[],
): BreadcrumbCrumb[] {
  const withoutHome = crumbs.filter((crumb) => crumb.href !== "/");
  const trimmed = withoutHome.slice(-3);

  return trimmed.map((crumb, index) => ({
    ...crumb,
    current: index === trimmed.length - 1,
  }));
}
