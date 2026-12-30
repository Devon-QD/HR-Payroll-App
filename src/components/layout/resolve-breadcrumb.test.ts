import { describe, expect, it } from "vitest";

import {
  resolveBreadcrumb,
  resolveHeaderCrumbs,
  shouldShowAppBreadcrumbs,
  simplifyAppBreadcrumbs,
  collapseCrumbs,
  crumbRequiredPermissions,
  parentCrumb,
  withCrumbAccess,
} from "@/src/components/layout/resolve-breadcrumb";

const employeeId = "cm12345678901234567890";
const recordId = "cm09876543210987654321";

function labels(pathname: string): string[] {
  return simplifyAppBreadcrumbs(resolveBreadcrumb(pathname)).map(
    (crumb) => crumb.label,
  );
}

describe("administration route breadcrumbs", () => {
  it("names the leave studio apart from Workflow Studio", () => {
    expect(labels("/people/leave/studio").at(-1)).toBe("Leave Policy Studio");
    expect(labels("/governance/studio").at(-1)).toBe("Workflow Studio");
  });

  it("labels a help request in Messages (no bare 'R' crumb)", () => {
    expect(labels("/messages/r/cmq9x2k7h0001abcdefghijkl")).toEqual(["Messages", "Request"]);
    expect(labels("/messages/r/new")).toEqual(["Messages", "Request help"]);
  });

  it("roots legacy /administration routes under Settings", () => {
    expect(resolveBreadcrumb("/administration/organization")[1]).toEqual({
      label: "Settings",
      href: "/settings",
      current: false,
    });
    expect(labels("/administration/organization")).toEqual([
      "Settings",
      "Company profile",
    ]);
    expect(labels("/administration/access")).toEqual([
      "Settings",
      "Users & roles",
    ]);
    expect(labels(`/administration/access/users/${recordId}`)).toEqual([
      "Settings",
      "Users & roles",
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
      "Email",
    ]);
    expect(labels("/administration/notifications/email/setup")).toEqual([
      "Settings",
      "Email",
      "Mail server",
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
    expect(labels("/assets/by-tag")).toEqual(["Resources", "Scan for a verification"]);
    expect(labels("/assets/verifications")).toEqual([
      "Resources",
      "Verification",
    ]);
    expect(labels("/people/documents/templates")).toEqual([
      "People",
      "Documents",
      "Letter templates",
    ]);
  });

  it("names the settings pages that live in other modules", () => {
    expect(labels("/people/leave/cover")).toEqual(["Settings", "Leave cover limits"]);
    expect(labels("/payroll/settings/expense-categories").at(-1)).toBe("Expense categories");
    expect(labels("/appraisals/templates").at(-1)).toBe("Appraisal templates");
    expect(labels("/administration/notifications/email/digest").at(-1)).toBe("Daily digest");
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
      "Settings",
      "Payroll settings",
      "NIS",
      "Class Z",
    ]);
    expect(labels("/payroll/settings/ach/banks")).toEqual([
      "Settings",
      "Payroll settings",
      "ACH salary file",
      "Banks & routing",
    ]);
    expect(labels("/payroll/settings/ach")).toEqual([
      "Settings",
      "Payroll settings",
      "ACH salary file",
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
      "/payroll/calculator",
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
      "Public holidays",
    ]);
    expect(labels("/people/leave/workflow")).toEqual([
      "Settings",
      "Earlier leave settings",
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
      "Earlier leave settings",
      "Alternative chains",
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
      "Payroll",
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
      "Add person",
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
    ).toEqual(["People", "Employee", "Contracts", "Contract"]);
    expect(
      labels(`/people/employees/${employeeId}/qualifications/new`),
    ).toEqual(["People", "Employee", "Qualifications", "New qualification"]);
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

/** Record display names registered by `[id]` pages (BreadcrumbRecordName). */
describe("record names in breadcrumbs", () => {
  const cases: { path: string; recordHref: string; generic: string }[] = [
    { path: `/assets/${recordId}`, recordHref: `/assets/${recordId}`, generic: "Asset" },
    { path: `/assets/${recordId}/edit`, recordHref: `/assets/${recordId}`, generic: "Asset" },
    { path: `/assets/verifications/${recordId}`, recordHref: `/assets/verifications/${recordId}`, generic: "Campaign" },
    { path: `/people/leave/${recordId}`, recordHref: `/people/leave/${recordId}`, generic: "Request" },
    { path: `/people/structure/positions/${recordId}`, recordHref: `/people/structure/positions/${recordId}`, generic: "Position" },
    { path: `/people/structure/positions/${recordId}/reporting`, recordHref: `/people/structure/positions/${recordId}`, generic: "Position" },
    { path: `/people/structure/positions/${recordId}/job-descriptions/new`, recordHref: `/people/structure/positions/${recordId}`, generic: "Position" },
    { path: `/people/structure/departments/${recordId}`, recordHref: `/people/structure/departments/${recordId}`, generic: "Department" },
    { path: `/people/structure/departments/${recordId}/edit`, recordHref: `/people/structure/departments/${recordId}`, generic: "Department" },
    { path: `/administration/access/roles/${recordId}`, recordHref: `/administration/access/roles/${recordId}`, generic: "Role" },
    { path: `/administration/access/roles/${recordId}/edit`, recordHref: `/administration/access/roles/${recordId}`, generic: "Role" },
    { path: `/administration/access/users/${recordId}`, recordHref: `/administration/access/users/${recordId}`, generic: "User" },
    { path: `/administration/access/users/${recordId}/edit`, recordHref: `/administration/access/users/${recordId}`, generic: "User" },
    { path: `/people/employees/${employeeId}/appraisals/${recordId}`, recordHref: `/people/employees/${employeeId}/appraisals/${recordId}`, generic: "Appraisal" },
    { path: `/me/appraisals/${recordId}`, recordHref: `/me/appraisals/${recordId}`, generic: "Appraisal" },
  ];

  it.each(cases)("$path shows a generic label without a name", ({ path, recordHref, generic }) => {
    const crumb = resolveBreadcrumb(path).find((c) => c.href === recordHref || (c.current && path === recordHref));
    expect(crumb?.label).toBe(generic);
  });

  it.each(cases)("$path shows the record name when registered", ({ path, recordHref }) => {
    const trail = resolveBreadcrumb(path, {
      labelOverrides: { [recordHref]: "Named record" },
    });
    expect(trail.map((c) => c.label)).toContain("Named record");
    expect(trail.map((c) => c.label)).not.toContain(undefined);
  });
});

describe("permission-aware crumbs", () => {
  it("knows which permissions open a crumb", () => {
    expect(crumbRequiredPermissions("/people")).toEqual([
      "people.directory.view",
      "people.manage",
    ]);
    expect(crumbRequiredPermissions("/people/leave")).toContain("leave.approve");
    expect(crumbRequiredPermissions("/administration/access")).toEqual([
      "administration.view",
    ]);
    expect(crumbRequiredPermissions("/notifications")).toBeNull();
  });

  it("renders parents the viewer cannot open as plain text", () => {
    const trail = simplifyAppBreadcrumbs(
      resolveBreadcrumb(`/people/leave/${recordId}`),
    );
    const onlyLeave = withCrumbAccess(trail, (...permissions) =>
      permissions.includes("leave.approve"),
    );
    expect(onlyLeave.map((c) => [c.label, c.linkable])).toEqual([
      ["People", false],
      ["Leave", true],
      ["Request", false],
    ]);
  });

  it("never links the current page", () => {
    const crumbs = withCrumbAccess(
      simplifyAppBreadcrumbs(resolveBreadcrumb("/assets/verifications")),
      () => true,
    );
    expect(crumbs.at(-1)?.linkable).toBe(false);
    expect(crumbs[0]?.linkable).toBe(true);
  });
});

describe("responsive collapse", () => {
  const deep = simplifyAppBreadcrumbs(
    resolveBreadcrumb(`/people/employees/${employeeId}/contracts/${recordId}/amend`),
  );

  it("keeps the root and the last two, hiding the middle", () => {
    const { head, hidden, tail } = collapseCrumbs(deep);
    expect(head.map((c) => c.label)).toEqual(["People"]);
    expect(hidden.map((c) => c.label)).toEqual(["Employee", "Contracts"]);
    expect(tail.map((c) => c.label)).toEqual(["Contract", "Amend"]);
  });

  it("does not collapse short trails", () => {
    const short = deep.slice(0, 3);
    expect(collapseCrumbs(short).hidden).toEqual([]);
    expect(
      [...collapseCrumbs(short).head, ...collapseCrumbs(short).tail].length,
    ).toBe(3);
  });

  it("gives phones the parent crumb", () => {
    expect(parentCrumb(deep)?.label).toBe("Contract");
    expect(parentCrumb(deep.slice(0, 1))).toBeNull();
  });

  it("leaves out steps that have no page of their own", () => {
    const id = "cmxm9xfob000l56jxpgjouu7b";
    const hrefs = (path: string) => resolveBreadcrumb(path).map((crumb) => crumb.href);
    expect(hrefs(`/people/employees/${id}/job-changes/${id}`)).not.toContain(`/people/employees/${id}/job-changes`);
    expect(hrefs(`/me/probation-reviews/${id}`)).not.toContain("/me/probation-reviews");
    expect(resolveBreadcrumb(`/people/employees/${id}/job-changes/${id}`).at(-1)?.label).toBe("Job change");
  });
});
