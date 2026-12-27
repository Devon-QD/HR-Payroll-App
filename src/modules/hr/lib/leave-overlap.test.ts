import { describe, expect, it } from "vitest";

import { daysInCommon, overlapFor, type OverlapRow } from "@/src/modules/hr/lib/leave-overlap";

const row = (over: Partial<OverlapRow> = {}): OverlapRow => ({ id: "r1", employeeId: "e1", employeeName: "Ana One", leaveTypeName: "Sick leave", startDate: "2027-01-04", endDate: "2027-01-08", status: "APPROVED", coverEmployeeId: null, ...over });
const period = { from: "2027-01-07", to: "2027-01-12" }, today = "2027-01-05";

describe("who else is away", () => {
  it("counts only the days in common", () => {
    expect(daysInCommon({ from: "2027-01-04", to: "2027-01-08" }, period)).toEqual({ from: "2027-01-07", to: "2027-01-08", days: 2 });
    expect(daysInCommon({ from: "2027-01-01", to: "2027-01-06" }, period)).toBeNull();
  });
  it("shows people away now even when they are back before the period", () => {
    const { people } = overlapFor([row({ endDate: "2027-01-06" })], period, today, { everyone: true }, null);
    expect(people).toMatchObject([{ awayNow: true, overlap: null }]);
  });
  it("does not call a request that is still waiting 'away now'", () => {
    const { people } = overlapFor([row({ status: "SUBMITTED" })], period, today, { everyone: true }, null);
    expect(people).toMatchObject([{ awayNow: false, waiting: true, overlap: { days: 2 } }]);
  });
  it("leaves out names the viewer may not see, and still counts them", () => {
    const decision = { everyone: false as const, full: new Set(["e1"]), limitedAll: false, limitedToday: false, isManager: true };
    const out = overlapFor([row(), row({ id: "r2", employeeId: "e2", employeeName: "Ben Two" }), row({ id: "r3", employeeId: "e2", startDate: "2027-01-11", endDate: "2027-01-12" })], period, today, decision, "me");
    expect(out.people.map((p) => p.employeeName)).toEqual(["Ana One"]);
    expect(out.unnamed).toBe(1);
  });
  it("leaves out the kind of leave when only names and dates may be seen", () => {
    const decision = { everyone: false as const, full: new Set<string>(), limitedAll: true, limitedToday: false, isManager: false };
    expect(overlapFor([row()], period, today, decision, "me").people).toMatchObject([{ employeeName: "Ana One", leaveTypeName: null }]);
  });
});
