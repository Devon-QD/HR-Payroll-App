import { describe, expect, it } from "vitest";

import { leaveCountsForPay, leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";

describe("leave that counts for pay", () => {
  it("counts approved and recorded leave", () => {
    expect(leaveCountsForPay("APPROVED")).toBe(true);
    expect(leaveCountsForPay("RECEIVED")).toBe(true);
  });

  it("does not count leave still in progress or ended without a yes", () => {
    for (const status of ["DRAFT", "SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "REJECTED", "CANCELLED", "WITHDRAWN", "RETURNED"]) {
      expect(leaveCountsForPay(status)).toBe(false);
    }
  });

  it("gives a fresh filter each time", () => {
    const first = leaveCountsForPayWhere();
    first.in.pop();
    expect(leaveCountsForPayWhere()).toEqual({ in: ["APPROVED", "RECEIVED"] });
  });
});
