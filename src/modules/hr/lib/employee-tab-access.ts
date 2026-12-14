/**
 * Which employee-record tabs a viewer may open (pure; tested).
 *
 * Each rule mirrors the guard on that tab's page, so a tab is shown only
 * when following it would not end in "not found" or a redirect (owner rule,
 * 2 Dec 2026: never show navigation to a page the viewer cannot open).
 * When a page guard changes, change its rule here too: the test pins both.
 */
import type { EmployeeEntityTabId } from "@/src/modules/hr/lib/employee-entity-tabs";

export type EmployeeTabViewer = {
  can: (code: string) => boolean;
  canAny: (...codes: string[]) => boolean;
  /** The viewer is this employee. */
  isOwn: boolean;
  /** The viewer is this employee's reporting officer. */
  isSupervisor: boolean;
};

const PEOPLE = ["people.directory.view", "people.manage"] as const;
const ASSETS_VIEW = ["assets.view", "assets.manage"] as const;
const PAYROLL_SETUP = [
  "payroll.setup",
  "payroll.manage",
  "payroll.bank_accounts.create",
  "payroll.bank_accounts.update",
  "payroll.allocations.manage",
] as const;

export function employeeTabAllowed(
  tab: EmployeeEntityTabId,
  viewer: EmployeeTabViewer,
): boolean {
  const people = viewer.canAny(...PEOPLE);
  const ownSelfService = viewer.isOwn && viewer.can("people.profile.view_own");
  switch (tab) {
    // resolveEmployeeProfileAccess
    case "profile":
    case "history":
      return people;
    // resolveEmployeeContractAccess
    case "contracts":
      return viewer.can("people.manage") || viewer.can("contracts.manage") || ownSelfService;
    // resolveEmployeeCorrespondenceAccess
    case "file":
      return (
        viewer.can("people.manage") ||
        ownSelfService ||
        (viewer.isSupervisor && viewer.can("people.profile.view_own"))
      );
    // people/employees/[id]/assets: assets view, inside the person's record
    case "assets":
      return viewer.canAny(...ASSETS_VIEW) && people;
    // payroll/employees/[id]: requirePayrollSetupAccess
    case "payroll":
      return viewer.canAny(...PAYROLL_SETUP);
    // requirePeopleManageAccess
    case "joining":
    case "job-description":
    case "appraisals":
      return viewer.can("people.manage");
  }
}
