import { describe, expect, it } from "vitest";

import { pageTransitionKey } from "@/src/components/layout/page-transition-key";

describe("pageTransitionKey", () => {
  it("keeps one key across My Profile tabs", () => {
    for (const path of ["/me", "/me/leave", "/me/payslips", "/me/assets?x=1"]) {
      expect(pageTransitionKey(path), path).toBe("/me");
    }
  });

  it("keeps one key across an employee record's tabs, payroll included", () => {
    for (const path of [
      "/people/employees/abc",
      "/people/employees/abc/history",
      "/people/employees/abc/payroll",
      "/payroll/employees/abc",
    ]) {
      expect(pageTransitionKey(path), path).toBe("/people/employees/abc");
    }
  });

  it("keeps one key across the Payroll hub pages (shared header)", () => {
    for (const path of ["/payroll", "/payroll/runs", "/payroll/salaries", "/payroll/board", "/payroll/gratuity"]) {
      expect(pageTransitionKey(path), path).toBe("/payroll:hub");
    }
    expect(pageTransitionKey("/payroll/settings")).toBe("/payroll/settings");
  });

  it("animates other pages per path", () => {
    expect(pageTransitionKey("/people/employees/new")).toBe("/people/employees/new");
    expect(pageTransitionKey("/people")).toBe("/people");
    expect(pageTransitionKey("/payroll/runs/1")).toBe("/payroll/runs/1");
  });
});
