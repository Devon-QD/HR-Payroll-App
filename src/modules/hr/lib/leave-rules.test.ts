import { describe, expect, it } from "vitest";

import {
  buildLeaveYouCanTake,
  evaluateCarriedOverExpiryAlert,
  formatCarriedOverExpiryMessage,
  leaveUsableFrom,
  parseLeaveRulesSettings,
  planLeaveMove,
  validateOverrideText,
  waitingPeriodMessage,
} from "@/src/modules/hr/lib/leave-rules";
import { planPersonalLeaveFromVacation } from "@/src/modules/hr/lib/personal-leave-from-vacation";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("parseLeaveRulesSettings", () => {
  it("defaults to each contract year deciding", () => {
    expect(parseLeaveRulesSettings(null).personalFromVacation).toBe("CONTRACT");
    expect(parseLeaveRulesSettings({ personalFromVacation: "SOMETIMES" }).personalFromVacation).toBe("CONTRACT");
  });
  it("keeps a valid choice", () => {
    expect(parseLeaveRulesSettings({ personalFromVacation: "ALWAYS" }).personalFromVacation).toBe("ALWAYS");
  });
});

describe("waiting period", () => {
  it("opens the same day of the month, months later", () => {
    expect(leaveUsableFrom(d("2026-03-12"), 6)?.toISOString().slice(0, 10)).toBe("2026-09-12");
  });
  it("uses the last day of a short month", () => {
    expect(leaveUsableFrom(d("2026-08-31"), 6)?.toISOString().slice(0, 10)).toBe("2027-02-28");
  });
  it("has no wait for 0 or blank", () => {
    expect(leaveUsableFrom(d("2026-01-01"), 0)).toBeNull();
    expect(leaveUsableFrom(d("2026-01-01"), null)).toBeNull();
  });
  it("refuses leave before the date and allows it on the date", () => {
    const base = { leaveTypeName: "Vacation leave", contractStart: d("2026-01-15"), waitBeforeUseMonths: 6 };
    expect(waitingPeriodMessage({ ...base, leaveStart: d("2026-07-14") })).toContain("from 2026-07-15");
    expect(waitingPeriodMessage({ ...base, leaveStart: d("2026-07-15") })).toBeNull();
  });
  it("allows it when HR waived the wait", () => {
    expect(
      waitingPeriodMessage({
        leaveTypeName: "Vacation leave",
        contractStart: d("2026-01-15"),
        waitBeforeUseMonths: 6,
        leaveStart: d("2026-02-01"),
        waived: true,
      }),
    ).toBeNull();
  });
});

describe("personal leave from vacation", () => {
  const days = [{ leaveDate: d("2026-05-04"), quantity: "1" }, { leaveDate: d("2026-05-05"), quantity: "1" }];
  const yearWithoutPersonal = [{ periodStart: d("2026-01-01"), periodEnd: d("2026-12-31"), personalDays: null }];
  it("ALWAYS takes every day off vacation, even with no year setting", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "2",
      chargeableDays: days,
      leaveYears: yearWithoutPersonal,
      mode: "ALWAYS",
    });
    expect(plan.vacationSliceQuantity).toBe("2");
    expect(plan.countedUtilization).toBe("2");
  });
  it("NEVER takes nothing off vacation, even when the year says so", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "2",
      chargeableDays: days,
      leaveYears: [{ ...yearWithoutPersonal[0], personalDays: "3" }],
      mode: "NEVER",
    });
    expect(plan.vacationSliceQuantity).toBeNull();
  });
  it("CONTRACT follows the year, as before", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "2",
      chargeableDays: days,
      leaveYears: yearWithoutPersonal,
    });
    expect(plan.vacationSliceQuantity).toBeNull();
  });
});

describe("carried-over leave expiry", () => {
  const base = { carriedForward: "5", availableBalance: "12", expiresOn: d("2027-04-01"), noticeDays: 30 };
  it("warns inside the notice days with the take-by date", () => {
    const alert = evaluateCarriedOverExpiryAlert({ ...base, asOf: d("2027-03-10") });
    expect(alert).toMatchObject({ atRiskDays: 5, takeByIso: "2027-03-31", daysUntilExpiry: 22, isUrgent: false });
    expect(formatCarriedOverExpiryMessage(alert!, { leaveTypeName: "Vacation leave" })).toBe(
      "You have 5 day(s) of vacation leave carried over from last year. Take them by 2027-03-31, or they will be lost.",
    );
  });
  it("is quiet before the notice days and after expiry", () => {
    expect(evaluateCarriedOverExpiryAlert({ ...base, asOf: d("2027-01-10") })).toBeNull();
    expect(evaluateCarriedOverExpiryAlert({ ...base, asOf: d("2027-04-02") })).toBeNull();
  });
  it("only counts what is still unused", () => {
    expect(evaluateCarriedOverExpiryAlert({ ...base, availableBalance: "2", asOf: d("2027-03-28") })).toMatchObject({
      atRiskDays: 2,
      isUrgent: true,
    });
  });
});

describe("override: move days to another contract", () => {
  it("takes unused days first, then days already lost", () => {
    expect(planLeaveMove({ quantity: 5, sourceAvailable: 3, sourceLost: 4 })).toEqual({
      ok: true,
      quantity: 5,
      takenOffSource: 3,
      restoredFromLost: 2,
    });
  });
  it("refuses more than unused and lost together", () => {
    const plan = planLeaveMove({ quantity: 8, sourceAvailable: 3, sourceLost: 4 });
    expect(plan.ok).toBe(false);
  });
  it("needs a reason and an authority", () => {
    expect(Object.keys(validateOverrideText({ reason: "", authority: "" }))).toEqual(["reason", "authority"]);
    expect(validateOverrideText({ reason: "Recalled from leave", authority: "CEO letter 4/2027" })).toEqual({});
  });
});

describe("leave you can take", () => {
  const rows = [
    { leaveTypeId: "vac", leaveTypeName: "Vacation", category: "VACATION", available: 4, usableFrom: "2027-03-12" },
    { leaveTypeId: "per", leaveTypeName: "Personal", category: "PERSONAL", available: 6, usableFrom: null },
    { leaveTypeId: "sick", leaveTypeName: "Sick", category: "SICK", available: 14, usableFrom: null },
  ];
  it("counts down while waiting, and personal from vacation waits too", () => {
    const items = buildLeaveYouCanTake({ rows, personalTakesFromVacation: true, asOf: d("2027-03-02") });
    expect(items[0]).toMatchObject({ opensOn: "2027-03-12", daysUntilOpen: 10, canApplyFor: 0 });
    expect(items[1]).toMatchObject({ opensOn: "2027-03-12", canApplyFor: 0 });
    expect(items[2]).toMatchObject({ opensOn: null, canApplyFor: 14 });
  });
  it("shows the days once open; personal is the lower of personal and vacation", () => {
    const items = buildLeaveYouCanTake({ rows, personalTakesFromVacation: true, asOf: d("2027-03-12") });
    expect(items[0]).toMatchObject({ opensOn: null, canApplyFor: 4 });
    expect(items[1]).toMatchObject({ canApplyFor: 4, limitedByVacation: true });
  });
  it("personal is separate when it does not come out of vacation", () => {
    const items = buildLeaveYouCanTake({ rows, personalTakesFromVacation: false, asOf: d("2027-03-02") });
    expect(items[1]).toMatchObject({ opensOn: null, canApplyFor: 6, limitedByVacation: false });
  });
});
