import { describe, expect, it } from "vitest";

import { awayText, repairDue, statusAfterRepair } from "./repairs";

describe("repairs", () => {
  it("goes back to whoever has it, fixed or not", () => {
    expect(statusAfterRepair(true, "FIXED")).toBe("ASSIGNED");
    expect(statusAfterRepair(true, "NOT_FIXED")).toBe("ASSIGNED");
  });
  it("is ready to give out only when fixed", () => {
    expect(statusAfterRepair(false, "FIXED")).toBe("AVAILABLE");
    expect(statusAfterRepair(false, "NOT_FIXED")).toBe("AWAITING_CHECK");
  });
  it("says who has it and when it is late", () => {
    expect(awayText("Massy", "3 Dec 2026")).toBe("At Massy since 3 Dec 2026");
    expect(awayText(null, "3 Dec 2026")).toBe("Away for repair since 3 Dec 2026");
    expect(repairDue(null, "2026-12-10")).toBeNull();
    expect(repairDue("2026-12-08", "2026-12-10")).toMatchObject({ state: "overdue", label: "2 days overdue" });
  });
});
