import { describe, expect, it } from "vitest";

import {
  isLeaveTakenStatus,
  LEAVE_TAKEN_STATUSES,
  leaveClashMessage,
  leaveRangesShareADay,
  type LeaveClash,
} from "@/src/modules/hr/lib/leave-day-clash";
import { isLeaveOverlapBlockingStatus } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";

const clash = (over: Partial<LeaveClash> = {}): LeaveClash => ({
  id: "lr1",
  requestNumber: "LR-0042",
  status: "APPROVED",
  startDate: new Date("2027-02-03T00:00:00.000Z"),
  endDate: new Date("2027-02-07T00:00:00.000Z"),
  leaveTypeName: "Vacation Leave",
  leaveTypeCategory: "VACATION",
  employeeName: "Ann Baptiste",
  ...over,
});

describe("which leave holds its days", () => {
  it("counts sent, waiting, approved and recorded leave", () => {
    for (const status of ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"]) {
      expect(isLeaveTakenStatus(status)).toBe(true);
    }
  });

  it("does not count drafts, rejected, cancelled, withdrawn or returned for correction", () => {
    for (const status of ["DRAFT", "REJECTED", "CANCELLED", "WITHDRAWN", "RETURNED"]) {
      expect(isLeaveTakenStatus(status)).toBe(false);
    }
  });

  it("is the one list the other leave rules use", () => {
    for (const status of [...LEAVE_TAKEN_STATUSES, "DRAFT", "REJECTED", "CANCELLED", "WITHDRAWN", "RETURNED"]) {
      expect(isLeaveOverlapBlockingStatus(status)).toBe(isLeaveTakenStatus(status));
    }
  });
});

describe("leaveRangesShareADay", () => {
  const r = (startDate: string, endDate: string) => ({ startDate, endDate });

  it("a shared first or last day is a clash", () => {
    expect(leaveRangesShareADay(r("2027-02-03", "2027-02-07"), r("2027-02-07", "2027-02-10"))).toBe(true);
    expect(leaveRangesShareADay(r("2027-02-03", "2027-02-07"), r("2027-01-30", "2027-02-03"))).toBe(true);
  });

  it("one inside the other, or the same single day, is a clash", () => {
    expect(leaveRangesShareADay(r("2027-02-01", "2027-02-28"), r("2027-02-10", "2027-02-10"))).toBe(true);
    expect(leaveRangesShareADay(r("2027-02-10", "2027-02-10"), r("2027-02-10", "2027-02-10"))).toBe(true);
  });

  it("back to back is not a clash", () => {
    expect(leaveRangesShareADay(r("2027-02-01", "2027-02-05"), r("2027-02-06", "2027-02-08"))).toBe(false);
    expect(leaveRangesShareADay(r("2027-02-08", "2027-02-12"), r("2027-02-01", "2027-02-05"))).toBe(false);
  });
});

describe("leaveClashMessage", () => {
  it("names the request, its type, dates and status for the person", () => {
    expect(leaveClashMessage(clash(), { self: true })).toBe(
      "You already have Vacation Leave on these days: LR-0042, from 3 Feb 2027 to 7 Feb 2027 (Approved). Leave can't be recorded twice for the same day. Choose other dates, or change or cancel LR-0042 first.",
    );
  });

  it("names the person when someone else is saving for them", () => {
    expect(leaveClashMessage(clash({ status: "PENDING_APPROVAL" }))).toMatch(/^Ann Baptiste already has Vacation Leave on these days: LR-0042, from 3 Feb 2027 to 7 Feb 2027 \(Pending Approval\)\./);
  });

  it("one day, recorded sick leave", () => {
    const text = leaveClashMessage(clash({ leaveTypeName: "Sick Leave", leaveTypeCategory: "SICK", status: "RECEIVED", startDate: "2027-02-04", endDate: "2027-02-04" }));
    expect(text).toContain("Sick Leave on these days: LR-0042, on 4 Feb 2027 (Recorded).");
  });

  it("works without a request number or a name", () => {
    const text = leaveClashMessage(clash({ requestNumber: null, employeeName: " " }));
    expect(text).toMatch(/^This person already has Vacation Leave on these days: an existing request,/);
    expect(text).toContain("change or cancel that request first.");
  });
});
