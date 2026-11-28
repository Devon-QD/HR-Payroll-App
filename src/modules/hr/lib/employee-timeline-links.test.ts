import { describe, expect, it } from "vitest";

import { resolveEmployeeTimelineLinks } from "@/src/modules/hr/lib/employee-timeline-links";

describe("resolveEmployeeTimelineLinks", () => {
  it("builds HR people links with lifecycle deep links", () => {
    const links = resolveEmployeeTimelineLinks("emp-1", "people");

    expect(links.profile).toBe("/people/employees/emp-1");
    expect(links.contracts).toBe("/people/employees/emp-1/contracts");
    expect(links.contract("c1")).toBe("/people/employees/emp-1/contracts/c1");
    expect(links.leave("l1")).toBe("/people/leave/l1");
    expect(links.assets).toBe("/people/employees/emp-1/assets");
    expect(links.documents).toBe("/people/employees/emp-1/documents");
    expect(links.onboarding).toBe(
      "/people/employees/emp-1/lifecycle#onboarding",
    );
    expect(links.offboarding).toBe(
      "/people/employees/emp-1/lifecycle#offboarding",
    );
  });

  it("builds ESS self links without lifecycle / offboarding hrefs", () => {
    const links = resolveEmployeeTimelineLinks("emp-1", "self");

    expect(links.profile).toBe("/me");
    expect(links.contracts).toBe("/me/contracts");
    expect(links.contract("c1")).toBe("/me/contracts");
    expect(links.leave("l1")).toBe("/people/leave/l1");
    expect(links.assets).toBe("/me/assets");
    expect(links.documents).toBe("/me/documents");
    expect(links.onboarding).toBeNull();
    expect(links.offboarding).toBeNull();
  });
});
