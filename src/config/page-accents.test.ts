import { describe, expect, it } from "vitest";

import { resolvePageAccent, resolvePageArea } from "@/src/config/page-accents";

describe("resolvePageAccent", () => {
  it("maps top-level modules", () => {
    expect(resolvePageAccent("/").id).toBe("dashboard");
    expect(resolvePageAccent("/payroll/runs/1").id).toBe("payroll");
    expect(resolvePageAccent("/assets").id).toBe("assets");
    expect(resolvePageAccent("/reports/payroll/employee").id).toBe("reports");
    expect(resolvePageAccent("/contracts").id).toBe("contracts");
    expect(resolvePageAccent("/administration/settings").id).toBe("admin");
    expect(resolvePageAccent("/settings").id).toBe("admin");
    expect(resolvePageAccent("/notifications").id).toBe("notifications");
    expect(resolvePageAccent("/me/leave").id).toBe("me");
  });

  it("maps People subsections", () => {
    expect(resolvePageAccent("/people").id).toBe("people");
    expect(resolvePageAccent("/people/employees/abc").id).toBe("people");
    expect(resolvePageAccent("/people/leave").id).toBe("leave");
    expect(resolvePageAccent("/people/leave/balances").id).toBe("leave");
    expect(resolvePageAccent("/people/documents").id).toBe("documents");
    expect(resolvePageAccent("/people/team-documents").id).toBe("documents");
    expect(resolvePageAccent("/people/lifecycle").id).toBe("lifecycle");
    expect(resolvePageAccent("/people/structure").id).toBe("organization");
  });
});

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
