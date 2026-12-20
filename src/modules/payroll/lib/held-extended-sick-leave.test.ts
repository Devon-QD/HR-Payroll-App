import { describe, expect, it } from "vitest";

import { unpaidLeaveParts } from "@/src/modules/payroll/lib/held-extended-sick-leave";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const sick = { name: "Sick Leave", isPaid: true, unit: "DAYS" as const };

describe("held extended sick days in payroll", () => {
  it("keeps unpaid leave as it is", () => {
    const unpaid = { startDate: d("2027-03-01"), endDate: d("2027-03-02"), requestedQuantity: 2, extendedQuantity: null, extendedFrom: null, leaveType: { ...sick, name: "Unpaid", isPaid: false } };
    expect(unpaidLeaveParts([unpaid])).toEqual([unpaid]);
  });

  it("drops paid leave with nothing extended", () => {
    expect(unpaidLeaveParts([{ startDate: d("2027-03-01"), endDate: d("2027-03-02"), requestedQuantity: 2, extendedQuantity: null, extendedFrom: null, leaveType: sick }])).toEqual([]);
    expect(unpaidLeaveParts([{ startDate: d("2027-03-01"), endDate: d("2027-03-02"), requestedQuantity: 2, extendedQuantity: 0, extendedFrom: d("2027-03-02"), leaveType: sick }])).toEqual([]);
  });

  it("makes the extended part of paid sick leave unpaid, from its first day", () => {
    const [part] = unpaidLeaveParts([{ startDate: d("2027-03-01"), endDate: d("2027-03-12"), requestedQuantity: 10, extendedQuantity: 7, extendedFrom: d("2027-03-04"), leaveType: sick }]);
    expect(part?.startDate).toEqual(d("2027-03-04"));
    expect(part?.endDate).toEqual(d("2027-03-12"));
    expect(part?.requestedQuantity).toBe(7);
    expect(part?.leaveType.name).toBe("Sick Leave past the balance (pay held until decided)");
    expect(part?.leaveType.unit).toBe("DAYS");
  });
});
