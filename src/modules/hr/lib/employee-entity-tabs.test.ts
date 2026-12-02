import { describe, expect, it } from "vitest";

import {
  employeeEntityTabs,
  isEmployeeEntityMoreTab,
} from "@/src/modules/hr/lib/employee-entity-tabs";

describe("employeeEntityTabs", () => {
  it("includes overview-first primary tabs for a full employee", () => {
    const { primary, more } = employeeEntityTabs({
      employeeId: "e1",
      current: "profile",
      workforceCategory: "EMPLOYEE",
      isFullEmployee: true,
    });

    expect(primary.map((tab) => tab.id)).toEqual([
      "profile",
      "contracts",
      "file",
      "assets",
      "payroll",
      "history",
    ]);
    expect(primary.map((tab) => tab.label)).toEqual([
      "Overview",
      "Contracts",
      "Employee file",
      "Assets",
      "Payroll",
      "History",
    ]);
    expect(primary.find((tab) => tab.id === "profile")?.current).toBe(true);
    expect(more.map((tab) => tab.id)).toEqual([
      "job-description",
      "appraisals",
    ]);
    expect(more.every((tab) => !tab.current)).toBe(true);
  });

  it("leaves History out for board members (payroll-only)", () => {
    const { primary } = employeeEntityTabs({
      employeeId: "b1",
      current: "profile",
      workforceCategory: "BOARD",
      isFullEmployee: false,
    });
    expect(primary.map((tab) => tab.id)).not.toContain("history");
  });

  it("marks More items current on orphan JD / appraisals routes", () => {
    const jd = employeeEntityTabs({
      employeeId: "e1",
      current: "job-description",
      workforceCategory: "EMPLOYEE",
      isFullEmployee: true,
    });
    expect(jd.primary.every((tab) => !tab.current)).toBe(true);
    expect(jd.more.find((tab) => tab.id === "job-description")?.current).toBe(
      true,
    );

    const appraisals = employeeEntityTabs({
      employeeId: "e1",
      current: "appraisals",
      workforceCategory: "EMPLOYEE",
      isFullEmployee: true,
    });
    expect(
      appraisals.more.find((tab) => tab.id === "appraisals")?.current,
    ).toBe(true);
  });

  it("hides employee-file tabs for non-employee payees", () => {
    const { primary, more } = employeeEntityTabs({
      employeeId: "e1",
      current: "contracts",
      workforceCategory: "BOARD_MEMBER",
      isFullEmployee: false,
    });

    expect(primary.map((tab) => tab.id)).toEqual([
      "profile",
      "contracts",
      "assets",
      "payroll",
      "history",
    ]);
    expect(more).toEqual([]);
  });

  it("respects assets and payroll feature gates", () => {
    const { primary } = employeeEntityTabs({
      employeeId: "e1",
      current: "profile",
      workforceCategory: "EMPLOYEE",
      assetsEnabled: false,
      payrollEnabled: false,
    });

    expect(primary.map((tab) => tab.id)).toEqual([
      "profile",
      "contracts",
      "file",
      "history",
    ]);
  });
});

describe("isEmployeeEntityMoreTab", () => {
  it("flags JD and appraisals", () => {
    expect(isEmployeeEntityMoreTab("job-description")).toBe(true);
    expect(isEmployeeEntityMoreTab("appraisals")).toBe(true);
    expect(isEmployeeEntityMoreTab("profile")).toBe(false);
  });
});
