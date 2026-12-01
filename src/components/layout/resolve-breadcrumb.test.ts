import { describe, expect, it } from "vitest";

import {
  resolveBreadcrumb,
  resolveHeaderCrumbs,
  shouldShowAppBreadcrumbs,
  simplifyAppBreadcrumbs,
} from "@/src/components/layout/resolve-breadcrumb";

const employeeId = "cm12345678901234567890";
const recordId = "cm09876543210987654321";

function labels(pathname: string): string[] {
  return simplifyAppBreadcrumbs(resolveBreadcrumb(pathname)).map(
    (crumb) => crumb.label,
  );
}

describe("administration route breadcrumbs", () => {
  it("roots legacy /administration routes under Settings", () => {
    expect(resolveBreadcrumb("/administration/organization")[1]).toEqual({
      label: "Settings",
      href: "/settings",
      current: false,
    });
    expect(labels("/administration/organization")).toEqual([
      "Settings",
      "Organization",
    ]);
    expect(labels("/administration/access")).toEqual([
      "Settings",
      "Users and roles",
    ]);
    expect(labels(`/administration/access/users/${recordId}`)).toEqual([
      "Settings",
      "Users and roles",
      "User",
    ]);
    expect(labels("/administration/allowances")).toEqual([
      "Settings",
      "Allowances",
    ]);
    expect(labels("/administration/allowances/new")).toEqual([
      "Settings",
      "New allowance",
    ]);
  });

  it("labels Advanced settings and skips page-less intermediate paths", () => {
    expect(labels("/administration/settings")).toEqual([
      "Settings",
      "Advanced settings",
    ]);
    expect(labels("/administration/settings/edit")).toEqual([
      "Settings",
      "Advanced settings",
      "Edit",
    ]);
    expect(labels("/administration/notifications/email")).toEqual([
      "Settings",
      "System email",
    ]);
    expect(labels("/administration/notifications/email/setup")).toEqual([
      "Settings",
      "System email",
      "Setup",
    ]);
  });

  it("treats the Settings hub as a top-level root", () => {
    expect(resolveBreadcrumb("/settings").map((crumb) => crumb.label)).toEqual(
      ["Dashboard", "Settings"],
    );
  });
});

describe("module-owned settings breadcrumbs", () => {
  it("keeps module roots for routes that are not Settings catalog destinations", () => {
    expect(labels("/assets/by-tag")).toEqual(["Assets", "Find asset"]);
    expect(labels("/assets/verifications")).toEqual([
      "Assets",
      "Verification",
    ]);
    expect(labels("/people/documents/templates")).toEqual([
      "People",
      "Documents",
      "Letter templates",
    ]);
  });

  it("roots contract workflow under Settings (catalog SoT)", () => {
    expect(labels("/contracts/workflow")).toEqual([
      "Settings",
      "Contract workflow",
    ]);
    expect(shouldShowAppBreadcrumbs(resolveBreadcrumb("/contracts/workflow"))).toBe(
      true,
    );
  });

  it("roots payroll settings under Settings (catalog SoT)", () => {
    expect(labels("/payroll/settings")).toEqual([
      "Settings",
      "Payroll settings",
    ]);
    expect(labels("/payroll/settings/paye")).toEqual([
      "Settings",
      "Payroll settings",
      "PAYE",
    ]);
    expect(labels("/payroll/settings/nis/class-z")).toEqual([
      "Payroll settings",
      "NIS",
      "Class Z",
    ]);
    expect(labels("/payroll/settings/ach/banks")).toEqual([
      "Payroll settings",
      "ACH",
      "Banks & routing",
    ]);
    expect(labels("/payroll/settings/ach")).toEqual([
      "Settings",
      "Payroll settings",
      "ACH",
    ]);
    expect(labels("/payroll/settings/institutions")).toEqual([
      "Settings",
      "Payroll settings",
      "Financial institutions",
    ]);
  });
});

describe("payroll list hub breadcrumbs", () => {
  it("hides AppHeader crumbs on PayrollNav list hubs", () => {
    for (const path of [
      "/payroll",
      "/payroll/runs",
      "/payroll/salaries",
      "/payroll/gratuity",
    ]) {
      expect(shouldShowAppBreadcrumbs(resolveBreadcrumb(path))).toBe(false);
    }
  });

  it("shows AppHeader crumbs on payroll settings (Settings catalog)", () => {
    expect(
      shouldShowAppBreadcrumbs(resolveBreadcrumb("/payroll/settings")),
    ).toBe(true);
    expect(
      shouldShowAppBreadcrumbs(resolveBreadcrumb("/payroll/settings/paye")),
    ).toBe(true);
  });

  it("labels pay-run entity crumbs via overrides", () => {
    const runId = "cm12345678901234567890";
    const trail = simplifyAppBreadcrumbs(
      resolveBreadcrumb(`/payroll/runs/${runId}`, {
        labelOverrides: { [`/payroll/runs/${runId}`]: "PR-2026-03" },
      }),
    ).map((crumb) => crumb.label);
    expect(trail).toEqual(["Payroll", "Runs", "PR-2026-03"]);
  });
});

describe("people leave route breadcrumbs", () => {
  it("keeps People as the root for leave routes", () => {
    expect(labels("/people/leave")).toEqual(["People", "Leave"]);
    expect(labels("/people/leave/new")).toEqual([
      "People",
      "Leave",
      "Request leave",
    ]);
    expect(labels(`/people/leave/${recordId}`)).toEqual([
      "People",
      "Leave",
      "Request",
    ]);
    expect(labels("/people/leave/balances")).toEqual([
      "People",
      "Leave",
      "Balances",
    ]);
    expect(labels("/people/leave/calendar")).toEqual([
      "People",
      "Leave",
      "Who’s Out",
    ]);
  });

  it("roots leave config under Settings (catalog SoT)", () => {
    expect(labels("/people/leave/holidays")).toEqual([
      "Settings",
      "Holidays",
    ]);
    expect(labels("/people/leave/workflow")).toEqual([
      "Settings",
      "Leave workflow",
    ]);
    expect(labels("/people/leave/types")).toEqual([
      "Settings",
      "Leave types",
    ]);
    expect(labels(`/people/leave/types/${recordId}`)).toEqual([
      "Settings",
      "Leave types",
      "Leave type",
    ]);
    expect(labels("/people/leave/workflow/profiles")).toEqual([
      "Settings",
      "Leave workflow",
      "Workflow profiles",
    ]);
  });

  it("shows AppHeader crumbs on Settings catalog destinations (no frosted back)", () => {
    for (const path of [
      "/people/leave/types",
      "/people/leave/holidays",
      "/people/leave/workflow",
      "/people/leave/workflow/profiles",
      "/payroll/settings",
      "/contracts/workflow",
      "/administration/organization",
    ]) {
      expect(shouldShowAppBreadcrumbs(resolveBreadcrumb(path))).toBe(true);
    }
    expect(
      shouldShowAppBreadcrumbs(resolveBreadcrumb(`/people/leave/types/${recordId}`)),
    ).toBe(true);
    expect(
      shouldShowAppBreadcrumbs(resolveBreadcrumb("/payroll/settings/paye")),
    ).toBe(true);
  });
});

describe("payroll employee route breadcrumbs", () => {
  it("keeps Payroll as the nav root for employee setup routes", () => {
    expect(labels(`/payroll/employees/${employeeId}`)).toEqual([
      "Payroll",
      "Employee",
    ]);
    expect(labels(`/payroll/employees/${employeeId}/payslip`)).toEqual([
      "Payroll",
      "Employee",
      "Payslip",
    ]);
    expect(labels(`/payroll/employees/${employeeId}/payslip/print`)).toEqual([
      "Employee",
      "Payslip",
      "Print",
    ]);
  });
});

describe("reports people category breadcrumbs", () => {
  it("labels the people category as People & HR to match the reports hub", () => {
    expect(labels("/reports/people/leave-balances")).toEqual([
      "Reports",
      "People & HR",
      "Leave Balances",
    ]);
    expect(labels("/reports/people/missing-documents")).toEqual([
      "Reports",
      "People & HR",
      "Missing Documents",
    ]);
    expect(labels("/reports/people/headcount")).toEqual([
      "Reports",
      "People & HR",
      "Headcount",
    ]);
    expect(labels("/reports/people/starters-leavers")).toEqual([
      "Reports",
      "People & HR",
      "Starters & leavers",
    ]);
    expect(labels("/reports/people/contract-type-mix")).toEqual([
      "Reports",
      "People & HR",
      "Contract type mix",
    ]);
  });
});

describe("employee route breadcrumbs", () => {
  it("does not repeat the employee directory root", () => {
    expect(labels(`/people/employees/${employeeId}`)).toEqual([
      "People",
      "Employee",
    ]);
    expect(labels("/people/employees/new")).toEqual([
      "People",
      "New person",
    ]);
    expect(labels("/people/board/new")).toEqual([
      "People",
      "Board",
      "New board member",
    ]);
  });

  it("keeps employee collection context on nested routes", () => {
    expect(
      labels(`/people/employees/${employeeId}/contracts/${recordId}`),
    ).toEqual(["Employee", "Contracts", "Contract"]);
    expect(
      labels(`/people/employees/${employeeId}/qualifications/new`),
    ).toEqual(["Employee", "Qualifications", "New qualification"]);
  });

  it("labels self-service employee-file records", () => {
    expect(labels(`/me/documents/${recordId}`)).toEqual([
      "My Profile",
      "Employee file",
      "Document",
    ]);
  });
});

describe("resolveHeaderCrumbs", () => {
  it("shows the section on hub pages instead of an empty top bar", () => {
    const crumbs = resolveHeaderCrumbs(resolveBreadcrumb("/payroll/runs"));
    expect(crumbs.map((crumb) => crumb.label)).toEqual(["Payroll"]);
    expect(crumbs[0]?.current).toBe(true);
  });

  it("shows nothing on the dashboard", () => {
    expect(resolveHeaderCrumbs(resolveBreadcrumb("/"))).toEqual([]);
  });
});
