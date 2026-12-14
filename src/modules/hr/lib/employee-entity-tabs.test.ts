import { describe, expect, it } from "vitest";

import { employeeEntityTabs } from "@/src/modules/hr/lib/employee-entity-tabs";
import { filterMeProfileTabs, meProfileTabs } from "@/src/modules/hr/lib/me-profile-tabs";

describe("employeeEntityTabs", () => {
  it("puts every tab on one strip, Job description last, for a full employee", () => {
    const { primary, more } = employeeEntityTabs({
      employeeId: "e1",
      current: "profile",
      workforceCategory: "EMPLOYEE",
      isFullEmployee: true,
    });

    expect(primary.map((tab) => tab.id)).toEqual([
      "profile",
      "joining",
      "contracts",
      "file",
      "assets",
      "payroll",
      "history",
      "appraisals",
      "job-description",
    ]);
    expect(primary.map((tab) => tab.label)).toEqual([
      "Overview",
      "Joining and leaving",
      "Contracts",
      "Employee file",
      "Assets",
      "Payroll",
      "History",
      "Appraisals",
      "Job description",
    ]);
    expect(primary.find((tab) => tab.id === "profile")?.current).toBe(true);
    expect(more).toEqual([]);
  });

  it("leaves History out for board members (payroll-only)", () => {
    const { primary } = employeeEntityTabs({
      employeeId: "b1",
      current: "profile",
      workforceCategory: "BOARD",
      isFullEmployee: false,
    });
    expect(primary.map((tab) => tab.id)).not.toContain("history");
    expect(primary.map((tab) => tab.id)).not.toContain("joining");
  });

  it("marks Job description and Appraisals current on their routes", () => {
    const jd = employeeEntityTabs({
      employeeId: "e1",
      current: "job-description",
      workforceCategory: "EMPLOYEE",
      isFullEmployee: true,
    });
    expect(jd.primary.find((tab) => tab.id === "job-description")?.current).toBe(true);

    const appraisals = employeeEntityTabs({
      employeeId: "e1",
      current: "appraisals",
      workforceCategory: "EMPLOYEE",
      isFullEmployee: true,
    });
    expect(
      appraisals.primary.find((tab) => tab.id === "appraisals")?.current,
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
      "joining",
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
      "joining",
      "contracts",
      "file",
      "history",
      "job-description",
    ]);
  });
});


describe("My Profile tabs", () => {
  const canAny = () => true;

  it("has no Gratuity tab and ends with Job description", () => {
    const { primary, more } = filterMeProfileTabs(meProfileTabs, {
      canAny,
      workforceCategory: "EMPLOYEE",
      hasDirectReports: true,
      hasAppraisals: true,
    });
    const ids = primary.map((tab) => tab.id);
    expect(ids).not.toContain("gratuity");
    expect(ids.at(-1)).toBe("job-description");
    expect(ids.at(-2)).toBe("appraisals");
    expect(more).toEqual([]);
  });

  it("hides Appraisals until HR has started one", () => {
    const { primary } = filterMeProfileTabs(meProfileTabs, {
      canAny,
      workforceCategory: "EMPLOYEE",
      hasAppraisals: false,
    });
    expect(primary.map((tab) => tab.id)).not.toContain("appraisals");
    expect(primary.at(-1)?.id).toBe("job-description");
  });
});
