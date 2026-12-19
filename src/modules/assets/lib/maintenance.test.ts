import { describe, expect, it } from "vitest";

import { addMonths, dueState, everyLabel, nextDueAfterVisit } from "./maintenance";

describe("maintenance dates", () => {
  it("adds months inside the month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonths("2026-06-30", 12)).toBe("2027-06-30");
  });

  it("says how close a due date is", () => {
    expect(dueState("2026-12-18", "2026-12-19")).toMatchObject({ state: "overdue", label: "1 day overdue" });
    expect(dueState("2026-12-19", "2026-12-19")).toMatchObject({ state: "soon", label: "Due today" });
    expect(dueState("2027-01-18", "2026-12-19")).toMatchObject({ state: "soon", days: 30 });
    expect(dueState("2027-01-19", "2026-12-19")).toMatchObject({ state: "later" });
  });

  it("moves a schedule on from the visit, never backwards", () => {
    expect(nextDueAfterVisit("2026-12-01", "2026-12-10", 6)).toBe("2027-06-10");
    expect(nextDueAfterVisit("2027-12-01", "2026-01-10", 6)).toBe("2027-12-01");
    expect(everyLabel(12)).toBe("Every year");
    expect(everyLabel(24)).toBe("Every 2 years");
    expect(everyLabel(3)).toBe("Every 3 months");
  });
});
