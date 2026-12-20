import { describe, expect, it } from "vitest";

import { extendedSickLines, heldShare, settleHeldDays } from "./extended-sick-pay";

const day = (date: string, weight = 1) => ({ leaveRequestId: "r1", date, weight, leaveTypeName: "Sick Leave" });
const half = { percent: 50, className: "Half pay" };
const full = { percent: 100, className: "Full pay" };

describe("heldShare", () => {
  it("holds everything until decided, the part not paid after", () => {
    expect(heldShare(1, null)).toBe(1);
    expect(heldShare(1, half)).toBe(0.5);
    expect(heldShare(0.5, half)).toBe(0.25);
    expect(heldShare(1, full)).toBe(0);
    expect(heldShare(1, { percent: 0, className: "No pay" })).toBe(1);
  });
});

describe("extendedSickLines", () => {
  it("one line per class, valued per day, with each day recorded", () => {
    const lines = extendedSickLines({
      days: [day("2027-03-15"), day("2027-03-16"), day("2027-03-17"), day("2027-03-18"), day("2027-03-19")],
      decisionOn: (d) => (d.date <= "2027-03-16" ? full : d.date <= "2027-03-18" ? half : null),
      dayValueOn: () => 200,
    });
    expect(lines.map((l) => [l.label, l.amount])).toEqual([
      ["Sick Leave at 100% (Full pay)", 0],
      ["Sick Leave at 50% (Half pay)", 200],
      ["Sick Leave past the balance (pay held until decided)", 200],
    ]);
    expect(lines[0]!.days).toEqual([
      { leaveRequestId: "r1", date: "2027-03-15", share: 0, dayValue: 200 },
      { leaveRequestId: "r1", date: "2027-03-16", share: 0, dayValue: 200 },
    ]);
    expect(lines[1]!.detail).toBe("2 days, the part not paid");
  });
});

describe("settleHeldDays", () => {
  const held = [
    { leaveRequestId: "r1", date: "2027-02-25", share: 1, dayValue: 180, leaveTypeName: "Sick Leave" },
    { leaveRequestId: "r1", date: "2027-02-26", share: 1, dayValue: 180, leaveTypeName: "Sick Leave" },
    { leaveRequestId: "r1", date: "2027-02-27", share: 0, dayValue: 180, leaveTypeName: "Sick Leave" },
  ];
  it("pays back days held in full and later decided at half pay", () => {
    const out = settleHeldDays({ held, targetOf: (_, date) => (date === "2027-02-27" ? 0 : 0.5) });
    expect(out.backPay?.amount).toBe(180);
    expect(out.backPay?.days.map((d) => d.share)).toEqual([-0.5, -0.5]);
    expect(out.recovery).toBeNull();
  });
  it("recovers a day paid in full and later decided at no pay", () => {
    const out = settleHeldDays({ held, targetOf: (_, date) => (date === "2027-02-27" ? 1 : 1) });
    expect(out.backPay).toBeNull();
    expect(out.recovery?.amount).toBe(180);
    expect(out.recovery?.days).toEqual([{ leaveRequestId: "r1", date: "2027-02-27", share: 1, dayValue: 180 }]);
  });
  it("adds up earlier settlements, so nothing is paid twice", () => {
    const settled = [...held, { leaveRequestId: "r1", date: "2027-02-25", share: -0.5, dayValue: 180, leaveTypeName: "Sick Leave" }, { leaveRequestId: "r1", date: "2027-02-26", share: -0.5, dayValue: 180, leaveTypeName: "Sick Leave" }];
    const out = settleHeldDays({ held: settled, targetOf: (_, date) => (date === "2027-02-27" ? 0 : 0.5) });
    expect(out).toEqual({ backPay: null, recovery: null });
  });
  it("pays back everything held when the leave is withdrawn", () => {
    const out = settleHeldDays({ held, targetOf: () => 0 });
    expect(out.backPay?.amount).toBe(360);
  });
});
