import { describe, expect, it } from "vitest";

import { buildMyToday, needsYouLine } from "@/src/modules/hr/lib/my-today";

const today = "2027-01-20";
const leave = (id: string, status: string, startDate: string, endDate: string) => ({ id, type: "Vacation", status, startDate, endDate });
const empty = { today, attention: [], leave: [], payslip: null, holidays: [] };

describe("buildMyToday", () => {
  it("is empty and calm with nothing on", () => {
    expect(buildMyToday(empty)).toEqual([]);
    expect(needsYouLine([])).toBe("Nothing needs you today");
  });

  it("puts what needs you first, then leave, payslip and the next holiday", () => {
    const rows = buildMyToday({
      today,
      attention: [{ key: "pending-acks", label: "1 letter to acknowledge", href: "/me/documents" }],
      leave: [leave("b", "PENDING_APPROVAL", "2027-06-01", "2027-06-04"), leave("a", "APPROVED", "2027-02-04", "2027-02-05"), leave("c", "APPROVED", "2027-03-01", "2027-03-02")],
      payslip: { id: "p", periodName: "December 2026", releasedOn: "2027-01-05" },
      holidays: [{ id: "h", name: "Carnival Monday", date: "2027-02-08" }, { id: "n", name: "Founders Day", date: "2027-01-25" }],
    });
    expect(rows.map((r) => r.id)).toEqual(["pending-acks", "leave-a", "leave-b", "payslip", "holiday-n"]);
    // Friday 5 February, then a weekend and a holiday Monday.
    expect(rows[1]!.detail).toContain("back 9 Feb 2027");
    expect(rows[2]!.title).toBe("Vacation waiting for approval");
    expect(needsYouLine(rows)).toBe("1 thing needs you");
    expect(needsYouLine(rows, 3)).toBe("2 things need you");
  });

  it("says when someone is away now, and drops an old payslip", () => {
    const rows = buildMyToday({ ...empty, leave: [leave("a", "APPROVED", "2027-01-19", "2027-01-22")], payslip: { id: "p", periodName: "November 2026", releasedOn: "2026-12-01" } });
    expect(rows.map((r) => r.title)).toEqual(["You are on vacation"]);
  });
});
