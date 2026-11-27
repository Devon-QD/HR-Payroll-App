import { describe, expect, it } from "vitest";

import {
  resolveBreadcrumb,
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
  it("keeps module roots for settings that live beside their module", () => {
    expect(labels("/contracts/workflow")).toEqual(["Contracts", "Workflow"]);
    expect(labels("/people/documents/templates")).toEqual([
      "Employees",
      "Documents",
      "Letter templates",
    ]);
    expect(labels("/payroll/settings/paye")).toEqual([
      "Payroll",
      "Settings",
      "PAYE",
    ]);
    expect(labels("/payroll/settings/nis/class-z")).toEqual([
      "Settings",
      "NIS",
      "Class Z",
    ]);
  });
});

describe("people leave route breadcrumbs", () => {
  it("keeps Employees as the People root for leave routes", () => {
    expect(labels("/people/leave")).toEqual(["Employees", "Leave"]);
    expect(labels("/people/leave/new")).toEqual([
      "Employees",
      "Leave",
      "Request leave",
    ]);
    expect(labels(`/people/leave/${recordId}`)).toEqual([
      "Employees",
      "Leave",
      "Request",
    ]);
    expect(labels("/people/leave/holidays")).toEqual([
      "Employees",
      "Leave",
      "Holidays",
    ]);
    expect(labels("/people/leave/balances")).toEqual([
      "Employees",
      "Leave",
      "Balances",
    ]);
    expect(labels("/people/leave/workflow")).toEqual([
      "Employees",
      "Leave",
      "Workflow",
    ]);
    expect(labels("/people/leave/types")).toEqual([
      "Employees",
      "Leave",
      "Types",
    ]);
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

describe("employee route breadcrumbs", () => {
  it("does not repeat the employee directory root", () => {
    expect(labels(`/people/employees/${employeeId}`)).toEqual([
      "Employees",
      "Employee",
    ]);
    expect(labels("/people/employees/new")).toEqual([
      "Employees",
      "New person",
    ]);
    expect(labels("/people/board/new")).toEqual([
      "Employees",
      "Board",
      "New board member",
    ]);
    // Header breadcrumbs keep the last three crumbs (Payroll is implied by nav).
    expect(labels("/payroll/settings/ach/banks")).toEqual([
      "Settings",
      "ACH",
      "Banks & routing",
    ]);
    expect(labels("/payroll/settings/ach")).toEqual([
      "Payroll",
      "Settings",
      "ACH",
    ]);
    expect(labels("/payroll/settings/institutions")).toEqual([
      "Payroll",
      "Settings",
      "Financial institutions",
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
      "Documents",
      "Document",
    ]);
  });
});
