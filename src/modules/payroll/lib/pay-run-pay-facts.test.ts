import { describe, expect, it } from "vitest";

import { decidePayRunClose } from "./pay-run-close-policy";
import { payRunClosingList, type PayRunPayFacts } from "./pay-run-pay-facts";

const facts = (over: Partial<PayRunPayFacts> = {}): PayRunPayFacts => ({ prepared: true, paymentCount: 12, markedSent: true, sentBy: null, sentAt: null, postedCount: 12, releasedCount: 12, unreleasedCount: 0, emailsPending: 0, ...over });

describe("payRunClosingList", () => {
  it("has every required line done exactly when closing is allowed", () => {
    for (const status of ["POSTED", "RECONCILED"])
      for (const prepared of [true, false])
        for (const markedSent of [true, false])
          for (const unreleasedCount of [0, 4])
            for (const emailsPending of [0, 2]) {
              const f = facts({ prepared, markedSent, unreleasedCount, releasedCount: 12 - unreleasedCount, emailsPending });
              const listed = payRunClosingList(status, f).filter((item) => !item.optional).every((item) => item.done);
              const allowed = decidePayRunClose({ status, paymentPrepared: prepared, disburseSentOrReconciled: markedSent, postedPayslipCount: 12, unreleasedCount, releasePendingCount: emailsPending }).ok;
              expect(listed).toBe(allowed);
            }
  });

  it("does not claim that matching the bank is needed", () => {
    expect(payRunClosingList("POSTED", facts()).at(-1)).toMatchObject({ id: "matched", done: false, optional: true });
  });

  it("counts payslips and waiting emails", () => {
    const release = (over: Partial<PayRunPayFacts>) => payRunClosingList("POSTED", facts(over)).find((item) => item.id === "payslips_released")!.detail;
    expect(release({ releasedCount: 3, unreleasedCount: 9 })).toBe("3 of 12 released");
    expect(release({ emailsPending: 1 })).toBe("1 email still going out");
  });
});
