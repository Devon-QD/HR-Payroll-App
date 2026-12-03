import { describe, expect, it } from "vitest";

import { describeStatutoryChanges } from "@/src/modules/payroll/lib/statutory-change";

const base = { paye: 0, nis: 450, healthSurcharge: 41.6 };

describe("describeStatutoryChanges", () => {
  it("flags PAYE that starts, however small", () => {
    expect(describeStatutoryChanges(base, { ...base, paye: 37.19 })).toEqual([
      "PAYE started: $0.00 → $37.19",
    ]);
  });

  it("flags PAYE that stops", () => {
    expect(describeStatutoryChanges({ ...base, paye: 120 }, base)).toEqual([
      "PAYE stopped: $120.00 → $0.00",
    ]);
  });

  it("flags a large PAYE move but not a small one", () => {
    expect(describeStatutoryChanges({ ...base, paye: 1000 }, { ...base, paye: 1300 })).toEqual([
      "PAYE changed: $1,000.00 → $1,300.00",
    ]);
    expect(describeStatutoryChanges({ ...base, paye: 1000 }, { ...base, paye: 1100 })).toEqual([]);
    expect(describeStatutoryChanges({ ...base, paye: 20 }, { ...base, paye: 28 })).toEqual([]);
  });

  it("flags NIS and Health Surcharge only when they start or stop", () => {
    expect(describeStatutoryChanges(base, { ...base, nis: 562.5, healthSurcharge: 52 })).toEqual([]);
    expect(describeStatutoryChanges(base, { ...base, nis: 0, healthSurcharge: 0 })).toEqual([
      "NIS stopped: $450.00 → $0.00",
      "Health Surcharge stopped: $41.60 → $0.00",
    ]);
  });

  it("says nothing without a prior period", () => {
    expect(describeStatutoryChanges(null, { ...base, paye: 500 })).toEqual([]);
  });
});
