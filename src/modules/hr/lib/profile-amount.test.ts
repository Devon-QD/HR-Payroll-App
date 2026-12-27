import { describe, expect, it } from "vitest";

import { checkProfileAmounts, describeProfileAmount, matchProfileAmount, profileAmountForContract, type ContractProfileAmounts, type ProfileAmount } from "./profile-amount";

const amount = (values: Partial<ProfileAmount> & { id: string }): ProfileAmount => ({
  leaveTypeId: "vac", daysPerYear: 15, minimumServiceMonths: 0, maximumServiceMonths: null, minimumSalary: null, maximumSalary: null, jobClassificationId: null, prorateFirstYear: true, prorateFinalYear: true, ...values,
});
const facts = (values: Partial<Parameters<typeof matchProfileAmount>[2]> = {}) => ({ serviceMonths: 6, salary: 5000, jobClassificationId: null, ...values });

describe("matchProfileAmount", () => {
  const bands = [amount({ id: "low", maximumSalary: 5000 }), amount({ id: "high", minimumSalary: 5000.01, daysPerYear: 20 })];

  it("includes both ends of a salary band", () => {
    expect(matchProfileAmount(bands, "vac", facts({ salary: 5000 }))?.id).toBe("low");
    expect(matchProfileAmount(bands, "vac", facts({ salary: 5000.01 }))?.id).toBe("high");
  });
  it("never guesses: an unknown salary fits no band, an unlimited amount fits anyone", () => {
    expect(matchProfileAmount(bands, "vac", facts({ salary: null }))).toBeNull();
    expect(matchProfileAmount([amount({ id: "all" })], "vac", { serviceMonths: null, salary: null, jobClassificationId: null })?.id).toBe("all");
    expect(matchProfileAmount([amount({ id: "s", minimumServiceMonths: 12 })], "vac", facts({ serviceMonths: null }))).toBeNull();
  });
  it("steps up on the month of service named", () => {
    const steps = [amount({ id: "a", maximumServiceMonths: 11 }), amount({ id: "b", minimumServiceMonths: 12 })];
    expect(matchProfileAmount(steps, "vac", facts({ serviceMonths: 11 }))?.id).toBe("a");
    expect(matchProfileAmount(steps, "vac", facts({ serviceMonths: 12 }))?.id).toBe("b");
  });
  it("the person's own job class wins over any class", () => {
    const rows = [amount({ id: "any" }), amount({ id: "officer", jobClassificationId: "o" })];
    expect(matchProfileAmount(rows, "vac", facts({ jobClassificationId: "o" }))?.id).toBe("officer");
    expect(matchProfileAmount(rows, "vac", facts({ jobClassificationId: "m" }))?.id).toBe("any");
    expect(matchProfileAmount(rows, "sick", facts())).toBeNull();
  });
});

describe("checkProfileAmounts", () => {
  const types = [{ id: "vac", name: "Vacation", requiresBalance: true }, { id: "jury", name: "Jury duty", requiresBalance: false }];
  const check = (rows: ProfileAmount[]) => checkProfileAmounts(rows, types, [{ id: "o", name: "Officer" }]).join(" ");
  it("accepts bands that meet without overlapping, and a class beside any class", () => {
    expect(check([amount({ id: "a", maximumSalary: 5000 }), amount({ id: "b", minimumSalary: 5000.01 }), amount({ id: "c", jobClassificationId: "o" })])).toBe("");
  });
  it("refuses two amounts for one person", () => {
    expect(check([amount({ id: "a", maximumSalary: 5000 }), amount({ id: "b", minimumSalary: 5000 })])).toContain("two amounts fit the same person");
    expect(check([amount({ id: "a" }), amount({ id: "b", minimumServiceMonths: 60 })])).toContain("two amounts");
  });
  it("refuses days on leave without a balance, empty days, backward limits and a lost class", () => {
    expect(check([amount({ id: "a", leaveTypeId: "jury" })])).toContain("no balance");
    expect(check([amount({ id: "a", daysPerYear: NaN })])).toContain("days a year");
    expect(check([amount({ id: "a", minimumServiceMonths: 12, maximumServiceMonths: 6 })])).toContain("last month");
    expect(check([amount({ id: "a", minimumSalary: 10, maximumSalary: 5 })])).toContain("highest salary");
    expect(check([amount({ id: "a", jobClassificationId: "gone" })])).toContain("no longer exists");
  });
  it("says an amount in words", () => {
    expect(describeProfileAmount(amount({ id: "a", daysPerYear: 20, minimumServiceMonths: 12, minimumSalary: 5000.01 }))).toBe("20 days a year, from 12 months of service, salary $5,000.01 or more");
  });
});

describe("profileAmountForContract", () => {
  const source: ContractProfileAmounts = {
    assignments: [{ profileId: "p", profileName: "Officers", startsOn: "2027-01-01", endsOn: null, versions: [{ id: "v", version: 1, effectiveFrom: "2027-01-01", leave: [{ leaveTypeId: "vac", isOffered: true, displayName: null, helpText: null, sortOrder: 0 }], amounts: [amount({ id: "high", minimumSalary: 5000.01, daysPerYear: 20 })] }] }],
    leaveTypeIds: { VAC: "vac", SICK: "sick", PERSONAL: null }, service: { serviceFrom: "HIRE_DATE", serviceBreakDays: 0, hireDate: "2026-01-01", recognisedFrom: null, periods: [] }, serviceMonths: "COMPLETED", jobClassByPosition: {},
  };
  const typed = { startDate: "2027-02-01", salary: "6000", salaried: true, positionId: "" };
  it("follows what is typed", () => {
    expect(profileAmountForContract(source, "VAC", typed)).toMatchObject({ profileName: "Officers", amount: { daysPerYear: 20 } });
    for (const other of [{ salary: "5000" }, { salary: "" }, { salaried: false }, { startDate: "2026-12-31" }, { startDate: "" }]) expect(profileAmountForContract(source, "VAC", { ...typed, ...other })).toBeNull();
    expect(profileAmountForContract(source, "SICK", typed)).toBeNull();
    expect(profileAmountForContract(null, "VAC", typed)).toBeNull();
  });
});
