import { describe, expect, it } from "vitest";

import {
  daysPastDue,
  isAssetDisposalStatus,
  isLoanOverdue,
  startOfUtcDay,
} from "./asset-loan";

describe("asset-loan helpers", () => {
  const today = startOfUtcDay(new Date("2026-11-27T15:00:00.000Z"));

  it("flags overdue when expectedReturnAt is before today", () => {
    expect(isLoanOverdue("2026-11-26", today)).toBe(true);
    expect(isLoanOverdue("2026-11-27", today)).toBe(false);
    expect(isLoanOverdue("2026-11-28", today)).toBe(false);
    expect(isLoanOverdue(null, today)).toBe(false);
  });

  it("counts days past due", () => {
    expect(daysPastDue("2026-11-25", today)).toBe(2);
  });

  it("recognises disposal statuses", () => {
    expect(isAssetDisposalStatus("RETIRED")).toBe(true);
    expect(isAssetDisposalStatus("LOST")).toBe(true);
    expect(isAssetDisposalStatus("STOLEN")).toBe(true);
    expect(isAssetDisposalStatus("AVAILABLE")).toBe(false);
  });
});
