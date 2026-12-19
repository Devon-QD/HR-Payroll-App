import { describe, expect, it } from "vitest";

import { resolvePageArea } from "@/src/config/page-accents";

describe("resolvePageArea", () => {
  it("maps HR / People routes", () => {
    for (const path of [
      "/people",
      "/people/employees/abc",
      "/people/employees/abc/history",
      "/people/leave/balances",
      "/people/structure",
      "/people/documents",
      "/people/lifecycle/onboarding",
      "/contracts",
      "/documents",
      "/reports/people/headcount",
      "/me",
      "/me/leave",
      "/me/job-description",
      "/me/payslips",
      "/me/payslip/123",
      "/me/gratuity",
      "/me/assets",
      "/people/employees/abc/payroll",
    ]) {
      expect(resolvePageArea(path), path).toBe("hr");
    }
  });

  it("maps Payroll & Finance routes, including Board members", () => {
    for (const path of [
      "/payroll",
      "/payroll/runs/1",
      "/payroll/board",
      "/payroll/board/abc/payslips",
      "/payroll/settings/paye",
      "/reports/payroll/monthly",
    ]) {
      expect(resolvePageArea(path), path).toBe("payroll");
    }
  });

  it("maps Assets & Settings routes", () => {
    for (const path of [
      "/assets",
      "/assets/abc",
      "/reports/assets/register",
      "/settings",
      "/settings/help-desk",
      "/administration/appearance",
    ]) {
      expect(resolvePageArea(path), path).toBe("assets");
    }
  });

  it("leaves the dashboard and communication pages on the organisation theme", () => {
    for (const path of [
      "/",
      "/inbox",
      "/messages",
      "/messages/abc",
      "/notifications",
      "/announcements",
      "/reports",
      "/account/security",
      "/payrollx",
      "/peoplefoo",
    ]) {
      expect(resolvePageArea(path), path).toBeNull();
    }
  });
});
