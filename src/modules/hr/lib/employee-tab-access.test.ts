import { describe, expect, it, vi } from "vitest";

// The capability lists live beside server loaders; no database is needed.
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { PAYROLL_SETUP_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { ASSETS_VIEW_CAPABILITIES } from "@/src/modules/assets/data/require-assets-access";
import { employeeEntityTabs } from "@/src/modules/hr/lib/employee-entity-tabs";
import {
  employeeTabAllowed,
  type EmployeeTabViewer,
} from "@/src/modules/hr/lib/employee-tab-access";

function viewer(codes: string[], extra: Partial<EmployeeTabViewer> = {}): EmployeeTabViewer {
  const set = new Set(codes);
  return {
    can: (code) => set.has(code),
    canAny: (...list) => list.some((code) => set.has(code)),
    isOwn: false,
    isSupervisor: false,
    ...extra,
  };
}

const tabsFor = (v: EmployeeTabViewer) => {
  const { primary, more } = employeeEntityTabs({
    employeeId: "e1",
    current: "profile",
    workforceCategory: "EMPLOYEE",
    isFullEmployee: true,
    allowed: (tab) => employeeTabAllowed(tab, v),
  });
  return [...primary, ...more].map((tab) => tab.id);
};

describe("employee record tabs follow page access", () => {
  it("HR officer without payroll sees no Payroll tab", () => {
    const tabs = tabsFor(viewer(["people.manage", "people.directory.view", "assets.view"]));
    expect(tabs).not.toContain("payroll");
    expect(tabs).toEqual(
      expect.arrayContaining(["profile", "joining", "contracts", "file", "assets", "history", "job-description", "appraisals"]),
    );
  });

  it("payroll officer with directory view sees Payroll but not HR-only tabs", () => {
    const tabs = tabsFor(viewer(["people.directory.view", "payroll.setup"]));
    expect(tabs).toContain("payroll");
    expect(tabs).not.toContain("contracts");
    expect(tabs).not.toContain("file");
    expect(tabs).not.toContain("job-description");
    expect(tabs).not.toContain("joining");
    expect(tabs).not.toContain("assets");
  });

  it("a reporting officer with directory view sees the employee file", () => {
    const tabs = tabsFor(
      viewer(["people.directory.view", "people.profile.view_own"], { isSupervisor: true }),
    );
    expect(tabs).toContain("file");
    expect(tabs).not.toContain("contracts");
  });

  it("uses the same capability lists as the page guards", () => {
    expect([...PAYROLL_SETUP_CAPABILITIES].every((code) =>
      employeeTabAllowed("payroll", viewer([code])),
    )).toBe(true);
    expect([...ASSETS_VIEW_CAPABILITIES].every((code) =>
      employeeTabAllowed("assets", viewer([code, "people.directory.view"])),
    )).toBe(true);
    expect(employeeTabAllowed("payroll", viewer(["payroll.view"]))).toBe(false);
  });
});
