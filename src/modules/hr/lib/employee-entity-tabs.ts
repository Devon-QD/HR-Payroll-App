import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";

export type EmployeeEntityTabId =
  | "profile"
  | "contracts"
  | "file"
  | "job-description"
  | "appraisals"
  | "assets"
  | "payroll"
  | "history";

export type EmployeeEntityTab = {
  id: EmployeeEntityTabId;
  href: string;
  label: string;
  current: boolean;
};

export type EmployeeEntityTabModel = {
  /** Primary strip: Overview · Contracts · File · Assets · Payroll · History */
  primary: EmployeeEntityTab[];
  /**
   * More overflow — Job description + Appraisals stay on dedicated routes
   * so chrome keeps an active state without crowding the strip.
   */
  more: EmployeeEntityTab[];
};

const MORE_TAB_IDS: ReadonlySet<EmployeeEntityTabId> = new Set([
  "job-description",
  "appraisals",
]);

/**
 * Shared HR employee workspace tabs (capability / feature gated).
 * Job description + Appraisals live in More — not the primary strip.
 */
export function employeeEntityTabs(input: {
  employeeId: string;
  current: EmployeeEntityTabId;
  workforceCategory?: string | null;
  /** Full EMPLOYEE category — used for file checklist / JD / appraisals eligibility. */
  isFullEmployee?: boolean;
  /** When false, hide the Assets tab (module feature off). */
  assetsEnabled?: boolean;
  /** When false, hide the Payroll tab (module feature off). */
  payrollEnabled?: boolean;
  /**
   * Viewer access per tab (see employee-tab-access.ts). A tab the viewer
   * cannot open is not shown. The current tab always stays visible.
   */
  allowed?: (tab: EmployeeEntityTabId) => boolean;
}): EmployeeEntityTabModel {
  const base = `/people/employees/${input.employeeId}`;
  const showFile = requiresEmployeeFile(input.workforceCategory);
  const assetsEnabled = input.assetsEnabled ?? true;
  const payrollEnabled = input.payrollEnabled ?? true;
  const fullEmployee = input.isFullEmployee ?? false;

  const primary: EmployeeEntityTab[] = [
    {
      id: "profile",
      href: base,
      label: "Overview",
      current: input.current === "profile",
    },
    {
      id: "contracts",
      href: `${base}/contracts`,
      label: "Contracts",
      current: input.current === "contracts",
    },
  ];

  if (showFile) {
    primary.push({
      id: "file",
      href: `${base}/documents`,
      label: "Employee file",
      current: input.current === "file",
    });
  }

  if (assetsEnabled) {
    primary.push({
      id: "assets",
      href: `${base}/assets`,
      label: "Assets",
      current: input.current === "assets",
    });
  }

  if (payrollEnabled) {
    primary.push({
      id: "payroll",
      // Inside the People record so the header and HR colour stay put.
      href: `${base}/payroll`,
      label: "Payroll",
      current: input.current === "payroll",
    });
  }

  // Board members are payroll-only: no HR history tab for them.
  if (input.workforceCategory !== "BOARD") primary.push({
    id: "history",
    href: `${base}/history`,
    label: "History",
    current: input.current === "history",
  });

  const more: EmployeeEntityTab[] = [];
  if (fullEmployee || showFile) {
    more.push({
      id: "job-description",
      href: `${base}/job-description`,
      label: "Job description",
      current: input.current === "job-description",
    });
  }
  if (fullEmployee) {
    more.push({
      id: "appraisals",
      href: `${base}/appraisals`,
      label: "Appraisals",
      current: input.current === "appraisals",
    });
  }

  const visible = (tab: EmployeeEntityTab) =>
    tab.current || !input.allowed || input.allowed(tab.id);
  return { primary: primary.filter(visible), more: more.filter(visible) };
}

/** True when `current` is a More-overflow destination (JD / appraisals). */
export function isEmployeeEntityMoreTab(
  current: EmployeeEntityTabId,
): boolean {
  return MORE_TAB_IDS.has(current);
}
