import { describe, expect, it } from "vitest";

import { checkPlanDraft } from "@/src/modules/hr/lib/leave-plan-drafts";

describe("saving a leave plan", () => {
  it("needs a person and a valid range", () => {
    expect(checkPlanDraft({ employeeId: "e1", startDate: "2027-01-04", endDate: "2027-01-08" })).toBeNull();
    expect(checkPlanDraft({ employeeId: "e1", startDate: "2027-01-04", endDate: "2027-01-04" })).toBeNull();
    expect(checkPlanDraft({ employeeId: "", startDate: "2027-01-04", endDate: "2027-01-08" })).toMatch(/who/);
    expect(checkPlanDraft({ employeeId: "e1", startDate: "", endDate: "2027-01-08" })).toMatch(/Pick the days/);
    expect(checkPlanDraft({ employeeId: "e1", startDate: "2027-13-40", endDate: "2027-01-08" })).toMatch(/Pick the days/);
    expect(checkPlanDraft({ employeeId: "e1", startDate: "2027-01-08", endDate: "2027-01-04" })).toMatch(/before the first/);
  });
});
