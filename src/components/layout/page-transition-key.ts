/**
 * Which part of a path the page enter animation follows. Tabs inside one
 * record (My Profile, an employee record, a pay run), and the Payroll hub pages, share a key, so switching tabs does
 * not replay the animation on the whole page: only the record body animates
 * (RecordBodyTransition). Every other route animates on each navigation.
 */
import { PAYROLL_HUB_PATHS } from "@/src/modules/payroll/lib/payroll-shell";

export function pageTransitionKey(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] ?? "").trim() || "/";

  if (path === "/me" || path.startsWith("/me/")) {
    return "/me";
  }

  // Messages is one screen (list + conversation). Opening it jumps to the
  // newest conversation; that, and picking another one, must not fade or
  // rebuild the screen (it threw away a menu opened at that moment).
  if (path === "/messages" || path.startsWith("/messages/")) {
    return "/messages";
  }

  const record = /^\/(?:people|payroll)\/employees\/([^/]+)(?:\/|$)/.exec(path);
  if (record && record[1] !== "new") {
    return `/people/employees/${record[1]}`;
  }

  // A pay run's tabs (Overview, Paysheet, Payslips, Payments, ACH) share its
  // band (PayRunWorkspaceShell). Print views and "new" stand alone.
  const payRun = /^\/payroll\/runs\/([^/]+)(?:\/([^/]+))?/.exec(path);
  if (payRun && payRun[1] !== "new" && payRun[2] !== "print") {
    return `/payroll/runs/${payRun[1]}`;
  }

  // Payroll hub pages share their header (PayrollSectionChrome).
  if ((PAYROLL_HUB_PATHS as readonly string[]).includes(path)) {
    return "/payroll:hub";
  }

  return path;
}
