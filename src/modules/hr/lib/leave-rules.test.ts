import { describe, expect, it } from "vitest";

import {
  buildLeaveYouCanTake,
  checkLeaveNotice,
  eachYearWaitMessage,
  keptDaysStillToMove,
  leaveOpeningInWindow,
  lockedYearAllowance,
  yearGrantsForBalance,
  describePersonalLeaveRule,
  evaluateCarriedOverExpiryAlert,
  formatCarriedOverExpiryMessage,
  leaveUsableFrom,
  parseLeaveRulesSettings,
  personalAfterFirstMonthsMessage,
  personalFirstMonthsEnd,
  planLeaveMove,
  sickLeaveAheadMessage,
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
  const base = { carriedForward: "5", availableBalance: "12", used: 0, expiresOn: d("2027-04-01"), noticeDays: 30 };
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
    expect(evaluateCarriedOverExpiryAlert({ ...base, used: 3, asOf: d("2027-03-10") })).toMatchObject({ atRiskDays: 2 });
    expect(evaluateCarriedOverExpiryAlert({ ...base, used: 5, asOf: d("2027-03-10") })).toBeNull();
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
  it("counts down while vacation waits; personal from vacation is open from the start", () => {
    const items = buildLeaveYouCanTake({ rows, personalTakesFromVacation: true, asOf: d("2027-03-02") });
    expect(items[0]).toMatchObject({ opensOn: "2027-03-12", daysUntilOpen: 10, canApplyFor: 0 });
    expect(items[1]).toMatchObject({ opensOn: null, canApplyFor: 4, limitedByVacation: true });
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

describe("personal leave only in the first months of a contract", () => {
  const rules = parseLeaveRulesSettings({ personalFromVacation: "FIRST_MONTHS" });

  it("defaults to the first 12 months, after which personal leave stops", () => {
    expect(rules).toMatchObject({
      personalFromVacation: "FIRST_MONTHS",
      personalFirstMonths: 12,
      personalAfterFirstMonths: "NOT_ALLOWED",
    });
    expect(parseLeaveRulesSettings({ personalFromVacation: "FIRST_MONTHS", personalFirstMonths: 0 }).personalFirstMonths).toBe(12);
    expect(parseLeaveRulesSettings({ personalFromVacation: "FIRST_MONTHS", personalFirstMonths: 6 }).personalFirstMonths).toBe(6);
  });

  it("the window ends on the contract anniversary", () => {
    expect(personalFirstMonthsEnd(rules, d("2026-03-12"))?.toISOString().slice(0, 10)).toBe("2027-03-12");
    expect(personalFirstMonthsEnd(parseLeaveRulesSettings({ personalFromVacation: "ALWAYS" }), d("2026-03-12"))).toBeNull();
  });

  it("takes days in the window off vacation, and none after", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "3",
      chargeableDays: [
        { leaveDate: d("2027-03-10"), quantity: "1" },
        { leaveDate: d("2027-03-11"), quantity: "1" },
        { leaveDate: d("2027-03-12"), quantity: "1" },
      ],
      leaveYears: [],
      mode: "FIRST_MONTHS",
      firstMonthsEnd: d("2027-03-12"),
    });
    expect(plan.vacationSliceQuantity).toBe("2");
  });

  it("refuses personal leave that runs past the window", () => {
    expect(personalAfterFirstMonthsMessage({ rules, contractStart: d("2026-03-12"), leaveEnd: d("2027-03-11") })).toBeNull();
    expect(personalAfterFirstMonthsMessage({ rules, contractStart: d("2026-03-12"), leaveEnd: d("2027-03-12") })).toContain(
      "first 12 months of a contract, up to 2027-03-11",
    );
    const separate = { ...rules, personalAfterFirstMonths: "SEPARATE" as const };
    expect(personalAfterFirstMonthsMessage({ rules: separate, contractStart: d("2026-03-12"), leaveEnd: d("2027-06-01") })).toBeNull();
  });

  it("Leave you can take: open with an end date, then closed; no wait for vacation", () => {
    const rows = [
      { leaveTypeId: "vac", leaveTypeName: "Vacation", category: "VACATION", available: 15, usableFrom: "2027-03-12" },
      { leaveTypeId: "per", leaveTypeName: "Personal", category: "PERSONAL", available: 3, usableFrom: null },
    ];
    const window = { endsOn: "2027-03-12", afterwards: "NOT_ALLOWED" as const };
    const during = buildLeaveYouCanTake({ rows, personalTakesFromVacation: true, asOf: d("2026-08-01"), personalWindow: window });
    expect(during[0]).toMatchObject({ opensOn: "2027-03-12", canApplyFor: 0 });
    expect(during[1]).toMatchObject({ opensOn: null, canApplyFor: 3, availableUntil: "2027-03-11", closedOn: null });
    const after = buildLeaveYouCanTake({ rows, personalTakesFromVacation: false, asOf: d("2027-03-12"), personalWindow: window });
    expect(after[0]).toMatchObject({ opensOn: null, canApplyFor: 15 });
    expect(after[1]).toMatchObject({ canApplyFor: 0, closedOn: "2027-03-11" });
    const separate = buildLeaveYouCanTake({
      rows,
      personalTakesFromVacation: false,
      asOf: d("2027-03-12"),
      personalWindow: { endsOn: "2027-03-12", afterwards: "SEPARATE" },
    });
    expect(separate[1]).toMatchObject({ canApplyFor: 3, closedOn: null, availableUntil: null });
  });

  it("describes the rule in one line", () => {
    expect(describePersonalLeaveRule(rules)).toBe(
      "Personal leave is for the first 12 months of a contract and comes off vacation leave. After that, vacation leave is used instead.",
    );
  });
});

describe("short notice", () => {
  const today = d("2027-05-01");
  const withReason = { shortNotice: "WITH_REASON" as const, shortNoticeMinimumDays: 0 };
  it("enough notice passes, whatever the rule", () => {
    expect(checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-31"), today, rules: withReason, reason: "" }).status).toBe("ENOUGH");
    expect(checkLeaveNotice({ requiredDays: 0, startDate: today, today, rules: withReason }).status).toBe("ENOUGH");
  });
  it("refuses short notice when the rule is off, or with no reason box", () => {
    const refuse = { shortNotice: "REFUSE" as const, shortNoticeMinimumDays: 0 };
    expect(checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-16"), today, rules: refuse, reason: "a good long reason" })).toMatchObject({
      status: "REFUSED",
      message: "This leave type requires at least 30 days notice.",
    });
    expect(checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-16"), today, rules: withReason }).status).toBe("REFUSED");
  });
  it("asks for a reason, then accepts it", () => {
    expect(checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-16"), today, rules: withReason, reason: "short" })).toMatchObject({
      status: "NEEDS_REASON",
      daysGiven: 15,
    });
    expect(
      checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-11"), today, rules: withReason, reason: "  Family emergency abroad  " }),
    ).toEqual({ status: "SHORT_ACCEPTED", daysGiven: 10, requiredDays: 30, reason: "Family emergency abroad" });
  });
  it("still refuses below the fewest days, even with a reason", () => {
    const floor = { shortNotice: "WITH_REASON" as const, shortNoticeMinimumDays: 7 };
    expect(checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-04"), today, rules: floor, reason: "Family emergency abroad" })).toMatchObject({
      status: "REFUSED",
    });
    expect(checkLeaveNotice({ requiredDays: 30, startDate: d("2027-05-08"), today, rules: floor, reason: "Family emergency abroad" }).status).toBe(
      "SHORT_ACCEPTED",
    );
  });
});

describe("sick leave entered ahead", () => {
  const ask = (entry: "AFTER_DAY" | "FROM_DAY" | "ANY_TIME", endDate: string, category = "SICK") =>
    sickLeaveAheadMessage({ category, entry, endDate, today: "2026-12-28" });

  it("waits for the day to pass unless the organisation chose otherwise", () => {
    expect(parseLeaveRulesSettings(null).sickLeaveEntry).toBe("AFTER_DAY");
    expect(parseLeaveRulesSettings({ shortNotice: "WITH_REASON", sickLeaveEntry: "NEVER" }).sickLeaveEntry).toBe("AFTER_DAY");
    expect(parseLeaveRulesSettings({ sickLeaveEntry: "FROM_DAY" }).sickLeaveEntry).toBe("FROM_DAY");
  });
  it("after the day: refuses today and later, allows yesterday", () => {
    expect(ask("AFTER_DAY", "2026-12-29")).toContain("after the day has passed");
    expect(ask("AFTER_DAY", "2026-12-28")).toContain("after the day has passed");
    expect(ask("AFTER_DAY", "2026-12-27")).toBeNull();
  });
  it("the other choices, and other leave", () => {
    expect(ask("FROM_DAY", "2026-12-29")).toContain("days ahead");
    expect(ask("FROM_DAY", "2026-12-28")).toBeNull();
    expect(ask("ANY_TIME", "2027-03-01")).toBeNull();
    expect(ask("AFTER_DAY", "2027-03-01", "VACATION")).toBeNull();
  });
});

describe("vacation wait counted each contract year", () => {
  const contractYears = [
    { periodStart: "2026-03-12", vacationDays: "15", additionalVacationDays: null },
    { periodStart: "2027-03-12", vacationDays: "15", additionalVacationDays: "2" },
    { periodStart: "2028-03-12", vacationDays: "15" },
  ];
  const whole = yearGrantsForBalance({
    category: "VACATION",
    cycleStart: d("2026-03-12"),
    cycleEnd: d("2029-03-11"),
    entitlement: 47,
    contractYears,
  });

  it("finds each year's allowance in a whole-contract balance", () => {
    expect(whole.map((year) => year.grant)).toEqual([15, 17, 15]);
  });

  it("falls back to the balance as one year", () => {
    expect(
      yearGrantsForBalance({ category: "OTHER", cycleStart: d("2027-03-12"), cycleEnd: d("2028-03-11"), entitlement: 10, contractYears }),
    ).toEqual([{ start: d("2027-03-12"), grant: 10 }]);
  });

  it("locks each year until month 11 of that year; carried days stay open", () => {
    // Month 5 of year 1: all three years locked.
    expect(lockedYearAllowance({ waitBeforeUseMonths: 11, years: whole, on: d("2026-08-01") })).toEqual({
      lockedDays: 47,
      opensOn: d("2027-02-12"),
    });
    // Month 2 of year 2: year 1 open, years 2 and 3 locked.
    const year2 = lockedYearAllowance({ waitBeforeUseMonths: 11, years: whole, on: d("2027-05-01") });
    expect(year2).toEqual({ lockedDays: 32, opensOn: d("2028-02-12") });
    // 5 days of year 1 left (carried): 5 can be taken, 6 cannot.
    const base = { leaveTypeName: "Vacation", available: 37, lockedDays: 32, opensOn: year2.opensOn, waitBeforeUseMonths: 11 };
    expect(eachYearWaitMessage({ ...base, requested: 5 })).toBeNull();
    expect(eachYearWaitMessage({ ...base, requested: 6 })).toBe(
      "Vacation for this contract year (32 days) can be taken after 11 months of the year, from 2028-02-12. " +
        "Until then you can take up to 5 days carried over from earlier years. " +
        "HR can record an override with the reason and authority if it must be taken earlier.",
    );
  });

  it("the card shows days now and more later", () => {
    const items = buildLeaveYouCanTake({
      rows: [
        { leaveTypeId: "vac", leaveTypeName: "Vacation", category: "VACATION", available: 20, usableFrom: null, lockedDays: 17, lockedOpensOn: "2028-02-12" },
      ],
      personalTakesFromVacation: false,
      asOf: d("2027-05-01"),
    });
    expect(items[0]).toMatchObject({ canApplyFor: 3, opensOn: null, moreLater: { days: 17, on: "2028-02-12" } });
    const none = buildLeaveYouCanTake({
      rows: [
        { leaveTypeId: "vac", leaveTypeName: "Vacation", category: "VACATION", available: 15, usableFrom: null, lockedDays: 15, lockedOpensOn: "2027-02-12" },
      ],
      personalTakesFromVacation: false,
      asOf: d("2026-08-01"),
    });
    expect(none[0]).toMatchObject({ canApplyFor: 0, opensOn: "2027-02-12", moreLater: null });
  });

  it("sends the now-open notice each year", () => {
    const base = { contractStart: d("2026-03-12"), waitBeforeUseMonths: 11 };
    expect(leaveOpeningInWindow({ ...base, eachYear: true, from: d("2028-02-08"), to: d("2028-02-14") })).toEqual({
      yearIndex: 2,
      opensOn: d("2028-02-12"),
    });
    expect(leaveOpeningInWindow({ ...base, eachYear: false, from: d("2028-02-08"), to: d("2028-02-14") })).toBeNull();
    expect(leaveOpeningInWindow({ ...base, eachYear: false, from: d("2027-02-10"), to: d("2027-02-12") })?.yearIndex).toBe(1);
  });
});

describe("approved carry-over", () => {
  it("counts kept days until they are moved", () => {
    expect(keptDaysStillToMove({ kept: 5, moved: 0 })).toBe(5);
    expect(keptDaysStillToMove({ kept: 5, moved: 3.5 })).toBe(1.5);
    expect(keptDaysStillToMove({ kept: 5, moved: 8 })).toBe(0);
  });
});
