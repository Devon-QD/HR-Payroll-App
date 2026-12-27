import { describe, expect, it } from "vitest";

import { buildChargeableLeaveDays, countWorkingDaysInclusive } from "@/src/modules/hr/lib/leave-day-math";
import { checkLeaveBalanceLink, linkedLeaveRefusal, planLinkedLeave, type LinkableType } from "@/src/modules/hr/lib/leave-balance-link";
import { paidLeaveDays } from "@/src/modules/payroll/lib/time-off-pay";

describe("days from another leave", () => {
  it("takes them from the right place for each choice", () => {
    expect(planLinkedLeave({ link: "SHARED", days: 3, ownAvailable: 0, linkedAvailable: 5 })).toEqual({ own: 0, linked: 3, shortfall: null });
    expect(planLinkedLeave({ link: "ALSO_FROM", days: 3, ownAvailable: 4, linkedAvailable: 5 })).toEqual({ own: 3, linked: 3, shortfall: null });
    expect(planLinkedLeave({ link: "WHEN_USED_UP", days: 5, ownAvailable: 2, linkedAvailable: 5 })).toEqual({ own: 2, linked: 3, shortfall: null });
    expect(planLinkedLeave({ link: "WHEN_USED_UP", days: 2, ownAvailable: 2, linkedAvailable: 0 })).toEqual({ own: 2, linked: 0, shortfall: null });
    // A balance already below zero gives nothing.
    expect(planLinkedLeave({ link: "WHEN_USED_UP", days: 2, ownAvailable: -1, linkedAvailable: 3 })).toEqual({ own: 0, linked: 2, shortfall: null });
    expect(planLinkedLeave({ link: "WHEN_USED_UP", days: 1, ownAvailable: 0.5, linkedAvailable: 3 })).toEqual({ own: 0.5, linked: 0.5, shortfall: null });
  });

  it("refuses when either side is short, and says which", () => {
    const names = { own: "Casual leave", linked: "Vacation Leave" };
    const say = (link: Parameters<typeof planLinkedLeave>[0]["link"], days: number, own: number, linked: number) =>
      linkedLeaveRefusal(link, planLinkedLeave({ link, days, ownAvailable: own, linkedAvailable: linked }), names, { own, linked });
    expect(say("SHARED", 3, 0, 1)).toBe("Casual leave takes days from Vacation Leave, which has 1 day left.");
    expect(say("ALSO_FROM", 3, 2, 9)).toBe("The requested leave exceeds the available balance of 2 days.");
    expect(say("ALSO_FROM", 3, 9, 2)).toBe("Casual leave takes days from Vacation Leave, which has 2 days left.");
    expect(say("WHEN_USED_UP", 5, 2, 1)).toBe("Casual leave has 2 days left, so 3 days would come from Vacation Leave, which has 1 day left.");
    expect(say("WHEN_USED_UP", 4, 2, 1)).toBe("Casual leave has 2 days left, so 2 days would come from Vacation Leave, which has 1 day left.");
    expect(say("SHARED", 1, 0, 1)).toBeNull();
  });

  it("only links leave that has days to give", () => {
    const vacation: LinkableType = { id: "v", name: "Vacation Leave", category: "VACATION", unit: "DAYS", requiresBalance: true, isActive: true, balanceLink: null };
    const casual = { id: "c", category: "OTHER", unit: "DAYS", requiresBalance: false };
    expect(checkLeaveBalanceLink(casual, "SHARED", vacation, [])).toBeNull();
    expect(checkLeaveBalanceLink(casual, "ALSO_FROM", vacation, [])).toContain("Tick");
    expect(checkLeaveBalanceLink({ ...casual, requiresBalance: true }, "SHARED", vacation, [])).toContain("Untick");
    expect(checkLeaveBalanceLink(casual, "SHARED", null, [])).toBe("Choose the leave its days come from.");
    expect(checkLeaveBalanceLink(casual, "SHARED", { ...vacation, id: "c" }, [])).toContain("not this one");
    expect(checkLeaveBalanceLink(casual, "SHARED", { ...vacation, isActive: false }, [])).toContain("no balance");
    expect(checkLeaveBalanceLink(casual, "SHARED", { ...vacation, balanceLink: "SHARED" }, [])).toContain("Choose that leave instead");
    expect(checkLeaveBalanceLink(casual, "SHARED", vacation, ["Study leave"])).toContain("Study leave already takes days from this leave");
    expect(checkLeaveBalanceLink({ ...casual, category: "PERSONAL" }, "SHARED", vacation, [])).toContain("Leave rules");
    expect(checkLeaveBalanceLink({ ...casual, category: "SICK", requiresBalance: true }, "WHEN_USED_UP", vacation, [])).toContain("sick leave policies");
  });
});

describe("leave counted in calendar days", () => {
  it("counts weekends and holidays, and marks them as they are", () => {
    // Thursday 24 December to Monday 28 December 2026, Christmas on the Friday.
    const days = buildChargeableLeaveDays("2026-12-24", "2026-12-28", ["2026-12-25"], "OTHER", null, true);
    expect(days.map((day) => day.quantity)).toEqual([1, 1, 1, 1, 1]);
    expect(days[1]).toMatchObject({ isPublicHoliday: true, isWorkingDay: false });
    expect(countWorkingDaysInclusive("2026-12-24", "2026-12-28", ["2026-12-25"], "OTHER", null, true)).toBe(5);
    expect(countWorkingDaysInclusive("2026-12-24", "2026-12-28", ["2026-12-25"], "OTHER")).toBe(2);
  });

  it("still pays only the working days in it", () => {
    const request = { startDate: "2026-12-24", endDate: "2026-12-28", quantity: 5, unit: "DAYS" as const, name: "Maternity", category: "OTHER" };
    expect(paidLeaveDays([request], ["2026-12-25"], "2026-12-01", "2026-12-31").map((day) => day.date)).toEqual(["2026-12-24", "2026-12-28"]);
  });
});
