import { describe, expect, it } from "vitest";

import {
  carryRuleMismatches,
  contractYearCycles,
  contractYearGrant,
  leaveKind,
  ownerContractYearCarryRules,
  planContractYearLeave,
  scaleUsageDays,
  type ContractYearCycle,
} from "./contract-year-leave";
import { contractYearIndex, planLeaveCycles } from "./leave-year";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);

function threeYears(): ContractYearCycle[] {
  return contractYearCycles({
    contractStart: d("2026-01-12"),
    contractEnd: d("2029-01-11"),
  });
}

function grantsOf(cycles: ContractYearCycle[], days: number) {
  return cycles.map(() => ({ days, source: "contract year" as const }));
}

const vacationRules = ownerContractYearCarryRules("VACATION")!;
const sickRules = ownerContractYearCarryRules("SICK")!;

describe("contract-year cycles", () => {
  it("splits a 3-year contract into three contract years", () => {
    const cycles = threeYears();
    expect(cycles.map((c) => [iso(c.start), iso(c.end), c.index, c.isLast])).toEqual([
      ["2026-01-12", "2027-01-11", 1, false],
      ["2027-01-12", "2028-01-11", 2, false],
      ["2028-01-12", "2029-01-11", 3, true],
    ]);
    expect(cycles.every((c) => !c.partialStart && !c.partialEnd)).toBe(true);
  });

  it("ends with a part year when the contract is not whole years", () => {
    const cycles = contractYearCycles({
      contractStart: d("2026-04-01"),
      contractEnd: d("2028-09-30"),
    });
    expect(cycles).toHaveLength(3);
    expect(iso(cycles[2].start)).toBe("2028-04-01");
    expect(iso(cycles[2].end)).toBe("2028-09-30");
    expect(cycles[2].partialEnd).toBe(true);
  });

  it("open-ended contracts roll yearly from the contract start", () => {
    const cycles = planLeaveCycles({
      basis: "CONTRACT_YEAR",
      contractStart: d("2026-03-01"),
      contractEnd: null,
      through: d("2027-03-05"),
    });
    expect(cycles.map((c) => iso(c.start))).toEqual(["2026-03-01", "2027-03-01"]);
  });

  it("numbers contract years from the contract start", () => {
    expect(contractYearIndex(d("2026-01-12"), d("2026-01-12"))).toBe(1);
    expect(contractYearIndex(d("2026-01-12"), d("2027-01-11"))).toBe(1);
    expect(contractYearIndex(d("2026-01-12"), d("2027-01-12"))).toBe(2);
    expect(contractYearIndex(d("2026-01-12"), d("2028-06-01"))).toBe(3);
  });
});

describe("contract-year allowance", () => {
  const rule = {
    annualEntitlement: 15,
    prorateFirstYear: true,
    prorateFinalYear: true,
    upfront: true,
  };
  const fullYear = threeYears()[0];
  const partYear = contractYearCycles({
    contractStart: d("2026-04-01"),
    contractEnd: d("2028-09-30"),
  })[2];

  it("uses the contract's leave-year row first (vacation includes additional days)", () => {
    expect(
      contractYearGrant({
        kind: "VACATION",
        cycle: fullYear,
        yearRow: {
          yearIndex: 1,
          vacationDays: 20,
          additionalVacationDays: 2,
          sickDays: 14,
          personalDays: 5,
        },
        contractDays: 15,
        rule,
      }),
    ).toEqual({ days: 22, source: "contract year" });
  });

  it("falls back to the contract's days, then the rule", () => {
    expect(
      contractYearGrant({ kind: "SICK", cycle: fullYear, yearRow: null, contractDays: 12, rule }),
    ).toEqual({ days: 12, source: "contract" });
    expect(
      contractYearGrant({ kind: "SICK", cycle: fullYear, yearRow: null, contractDays: null, rule }),
    ).toEqual({ days: 15, source: "rule" });
    expect(
      contractYearGrant({ kind: "PERSONAL", cycle: fullYear, yearRow: null, contractDays: 9, rule: null }),
    ).toBeNull();
  });

  it("pro-rates the last part year by months (6 of 12)", () => {
    expect(
      contractYearGrant({
        kind: "VACATION",
        cycle: partYear,
        yearRow: {
          yearIndex: 3,
          vacationDays: 20,
          additionalVacationDays: null,
          sickDays: 14,
          personalDays: 5,
        },
        contractDays: null,
        rule,
      }),
    ).toEqual({ days: 10, source: "contract year" });
    expect(
      contractYearGrant({ kind: "SICK", cycle: partYear, yearRow: null, contractDays: null, rule }),
    ).toEqual({ days: 7.5, source: "rule" });
  });

  it("does not pro-rate a part year when the rule says not to", () => {
    expect(
      contractYearGrant({
        kind: "SICK",
        cycle: partYear,
        yearRow: null,
        contractDays: null,
        rule: { ...rule, prorateFinalYear: false },
      }),
    ).toEqual({ days: 15, source: "rule" });
  });
});

describe("contract-year carry and loss", () => {
  it("vacation rolls unused days into the next contract year with no cap", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "VACATION",
      cycles,
      grants: grantsOf(cycles, 15),
      rules: vacationRules,
      usage: [{ date: d("2026-05-04"), quantity: 3, bucket: "taken" }],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 3,
      ledgerReserved: 0,
      asOf: d("2027-03-01"),
    });
    const [y1, y2, y3] = plan.years;
    expect(y1).toMatchObject({ ended: true, taken: 3, left: 12, carriedOut: 12, lost: 0 });
    expect(y2).toMatchObject({ open: true, ended: false, carriedIn: 12, left: 27 });
    expect(y3).toMatchObject({ open: false, grant: 15 });
    expect(plan.warnings).toEqual([]);
  });

  it("sick and personal leave do not carry: unused days are lost each contract year", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "SICK",
      cycles,
      grants: grantsOf(cycles, 14),
      rules: sickRules,
      usage: [{ date: d("2026-08-10"), quantity: 2, bucket: "taken" }],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 2,
      ledgerReserved: 0,
      asOf: d("2027-02-01"),
    });
    expect(plan.years[0]).toMatchObject({ left: 12, carriedOut: 0, lost: 12 });
    expect(plan.years[1]).toMatchObject({ carriedIn: 0, left: 14 });
  });

  it("everything unused is lost at the contract end, carry included", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "VACATION",
      cycles,
      grants: grantsOf(cycles, 15),
      rules: vacationRules,
      usage: [{ date: d("2028-03-01"), quantity: 5, bucket: "taken" }],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 5,
      ledgerReserved: 0,
      asOf: d("2029-01-12"),
    });
    const [y1, y2, y3] = plan.years;
    expect(y1.carriedOut).toBe(15);
    expect(y2.carriedOut).toBe(30);
    expect(y3).toMatchObject({ isLast: true, carriedIn: 30, taken: 5, left: 40, carriedOut: 0, lost: 40 });
  });

  it("a leave request across the anniversary is split by the days in each year", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "VACATION",
      cycles,
      grants: grantsOf(cycles, 15),
      rules: vacationRules,
      usage: [
        { date: d("2027-01-08"), quantity: 1, bucket: "taken" },
        { date: d("2027-01-11"), quantity: 1, bucket: "taken" },
        { date: d("2027-01-12"), quantity: 1, bucket: "taken" },
        { date: d("2027-01-13"), quantity: 1, bucket: "taken" },
      ],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 4,
      ledgerReserved: 0,
      asOf: d("2027-02-01"),
    });
    expect(plan.years[0]).toMatchObject({ taken: 2, carriedOut: 13 });
    expect(plan.years[1]).toMatchObject({ taken: 2, carriedIn: 13, left: 26 });
  });

  it("carry from an earlier contract and opening balances land in year 1", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "VACATION",
      cycles,
      grants: grantsOf(cycles, 15),
      rules: vacationRules,
      usage: [],
      openingAndCarried: 3.75,
      dated: [{ date: d("2027-06-01"), quantity: 1 }],
      ledgerTaken: 0,
      ledgerReserved: 0,
      asOf: d("2027-07-01"),
    });
    expect(plan.years[0]).toMatchObject({ other: 3.75, carriedOut: 18.75 });
    expect(plan.years[1]).toMatchObject({ other: 1, left: 34.75 });
  });

  it("books taken days that no request explains in the current year, with a warning", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "SICK",
      cycles,
      grants: grantsOf(cycles, 14),
      rules: sickRules,
      usage: [],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 1.5,
      ledgerReserved: 0,
      asOf: d("2026-06-01"),
    });
    expect(plan.undatedTaken).toBe(1.5);
    expect(plan.years[0].left).toBe(12.5);
    expect(plan.warnings[0]).toMatch(/not linked to dated requests/);
  });

  it("an ended year with leave still reserved is held for HR, not closed", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "SICK",
      cycles,
      grants: grantsOf(cycles, 14),
      rules: sickRules,
      usage: [{ date: d("2026-12-01"), quantity: 1, bucket: "reserved" }],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 0,
      ledgerReserved: 1,
      asOf: d("2027-02-01"),
    });
    expect(plan.years[0]).toMatchObject({ heldForReserved: true, lost: 0, carriedOut: 0 });
  });

  it("a capped carry with an expiry window matches the carry-forward job", () => {
    const cycles = threeYears();
    const plan = planContractYearLeave({
      kind: "VACATION",
      cycles,
      grants: grantsOf(cycles, 15),
      rules: { carryForwardAllowed: true, carryForwardLimit: 5, carryForwardExpiryDays: 90 },
      usage: [],
      openingAndCarried: 0,
      dated: [],
      ledgerTaken: 0,
      ledgerReserved: 0,
      asOf: d("2027-06-01"),
    });
    expect(plan.years[0]).toMatchObject({ carriedOut: 5, lost: 10 });
    expect(plan.years[1]).toMatchObject({ carriedIn: 5, carriedInExpired: 5, left: 15 });
  });

  it("leave taken before the window closes uses the carried days first", () => {
    const cycles = threeYears();
    const planWith = (date: Date) =>
      planContractYearLeave({
        kind: "VACATION",
        cycles,
        grants: grantsOf(cycles, 15),
        rules: { carryForwardAllowed: true, carryForwardLimit: 5, carryForwardExpiryDays: 90 },
        usage: [{ date, quantity: 5, bucket: "taken" }],
        openingAndCarried: 0,
        dated: [],
        ledgerTaken: 5,
        ledgerReserved: 0,
        asOf: d("2027-11-01"),
      }).years[1];
    const start = cycles[1].start;
    const dayOfYear = (n: number) => new Date(start.getTime() + n * 86_400_000);
    expect(planWith(dayOfYear(89))).toMatchObject({ carriedInExpired: 0, left: 15 });
    expect(planWith(dayOfYear(90))).toMatchObject({ carriedInExpired: 5, left: 10 });
  });
});

describe("owner's carry rules", () => {
  it("flags leave-type settings that differ", () => {
    expect(
      carryRuleMismatches("VACATION", {
        carryForwardAllowed: true,
        carryForwardLimit: 10,
        carryForwardExpiryDays: null,
      }),
    ).toEqual([`"Most days carried into the next year" must be blank (now 10)`]);
    expect(
      carryRuleMismatches("SICK", {
        carryForwardAllowed: false,
        carryForwardLimit: null,
        carryForwardExpiryDays: null,
      }),
    ).toEqual([]);
    expect(
      carryRuleMismatches("PERSONAL", {
        carryForwardAllowed: true,
        carryForwardLimit: null,
        carryForwardExpiryDays: null,
      }),
    ).toHaveLength(1);
  });

  it("classifies leave types by category, then code", () => {
    expect(leaveKind({ category: "OTHER", code: "VAC" })).toBe("VACATION");
    expect(leaveKind({ category: "PERSONAL", code: "X" })).toBe("PERSONAL");
    expect(leaveKind({ category: "OTHER", code: "STUDY" })).toBe("OTHER");
  });

  it("spreads a vacation slice over the request's days", () => {
    const days = scaleUsageDays(
      [
        { date: d("2026-05-04"), quantity: 1 },
        { date: d("2026-05-05"), quantity: 1 },
        { date: d("2026-05-06"), quantity: 1 },
      ],
      2,
    );
    expect(days.map((day) => day.quantity)).toEqual([0.67, 0.67, 0.66]);
  });
});
