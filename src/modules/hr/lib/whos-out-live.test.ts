import { describe, expect, it } from "vitest";

import {
  countWorkingDays,
  coverLevel,
  isOnLeaveNow,
  leavePhase,
  leaveProgress,
  nextWorkingDay,
  peopleOutOn,
} from "./whos-out-live";

const holidays = new Set(["2026-12-25", "2026-12-26", "2027-01-01"]);

describe("working days", () => {
  it("skips weekends and holidays", () => {
    // Mon 21 – Sun 27 Dec 2026: Christmas (Fri) is off, Boxing Day is a Saturday.
    expect(countWorkingDays("2026-12-21", "2026-12-27", holidays)).toBe(4);
    expect(countWorkingDays("2026-12-10", "2026-12-09", holidays)).toBe(0);
  });

  it("finds the next working day after a long weekend", () => {
    expect(nextWorkingDay("2026-12-24", holidays)).toBe("2026-12-28");
    expect(nextWorkingDay("2026-12-31", holidays)).toBe("2027-01-04");
    expect(nextWorkingDay("2026-12-10", holidays)).toBe("2026-12-11");
  });
});

describe("leave phase and progress", () => {
  const entry = { startDate: "2026-12-07", endDate: "2026-12-18", status: "APPROVED" };

  it("is live only for approved leave covering today", () => {
    expect(leavePhase(entry, "2026-12-10")).toBe("live");
    expect(leavePhase(entry, "2026-12-06")).toBe("upcoming");
    expect(leavePhase(entry, "2026-12-19")).toBe("finished");
    expect(leavePhase({ ...entry, status: "PENDING_APPROVAL" }, "2026-12-10")).toBe("pending");
    expect(isOnLeaveNow({ ...entry, status: "RECEIVED" }, "2026-12-10")).toBe(true);
  });

  it("counts days used, days left and the day back", () => {
    expect(leaveProgress(entry, "2026-12-10", holidays)).toEqual({
      total: 10,
      used: 4,
      left: 6,
      backOn: "2026-12-21",
    });
    expect(leaveProgress(entry, "2026-12-01", holidays).used).toBe(0);
    expect(leaveProgress(entry, "2026-12-30", holidays).left).toBe(0);
  });
});

describe("team cover", () => {
  it("counts each person once and ignores pending requests", () => {
    const out = peopleOutOn(
      [
        { employeeId: "a", startDate: "2026-12-01", endDate: "2026-12-12", status: "APPROVED" },
        { employeeId: "a", startDate: "2026-12-10", endDate: "2026-12-10", status: "APPROVED" },
        { employeeId: "b", startDate: "2026-12-10", endDate: "2026-12-10", status: "SUBMITTED" },
      ],
      "2026-12-10",
    );
    expect(out.map((e) => e.employeeId)).toEqual(["a"]);
  });

  it("compares people at work with the minimum", () => {
    expect(coverLevel({ headcount: 6, out: 1, minimumOnDuty: 4 })).toBe("covered");
    expect(coverLevel({ headcount: 6, out: 2, minimumOnDuty: 4 })).toBe("atMinimum");
    expect(coverLevel({ headcount: 6, out: 3, minimumOnDuty: 4 })).toBe("below");
    expect(coverLevel({ headcount: 3, out: 3, minimumOnDuty: null })).toBe("below");
    expect(coverLevel({ headcount: 3, out: 2, minimumOnDuty: null })).toBe("covered");
    expect(coverLevel({ headcount: 0, out: 0, minimumOnDuty: 2 })).toBe("unknown");
  });
});
