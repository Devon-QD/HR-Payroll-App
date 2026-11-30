import { describe, expect, it } from "vitest";

import {
  WARRANTY_EXPIRING_SOON_DAYS,
  isOpenLoanOverdue,
  warrantyAttention,
  warrantyRegisterLabel,
} from "./asset-attention-rules";

const NOW = new Date("2026-11-29T15:00:00.000Z");

describe("asset attention rules", () => {
  it("uses the existing 90-day warranty window", () => {
    expect(WARRANTY_EXPIRING_SOON_DAYS).toBe(90);
  });

  it("flags expired and expiring warranties only when a date is stored", () => {
    expect(warrantyAttention(null, NOW)).toBeNull();
    expect(warrantyAttention("", NOW)).toBeNull();
    expect(warrantyAttention("2026-11-28", NOW)?.kind).toBe("expired");
    expect(warrantyAttention("2026-11-29", NOW)?.kind).toBe("expiring");
    expect(warrantyAttention("2027-02-27", NOW)?.kind).toBe("expiring");
    expect(warrantyAttention("2027-02-28", NOW)).toBeNull();
  });

  it("labels a missing warranty as not recorded, never expired", () => {
    expect(warrantyRegisterLabel(null, NOW)).toEqual({ kind: "missing" });
    expect(warrantyRegisterLabel("", NOW)).toEqual({ kind: "missing" });
    expect(warrantyRegisterLabel("not-a-date", NOW)).toEqual({ kind: "missing" });
    expect(warrantyRegisterLabel("2026-11-28", NOW)).toEqual({
      kind: "expired",
      endsOn: "2026-11-28",
    });
    expect(warrantyRegisterLabel("2027-08-28", NOW)).toEqual({
      kind: "active",
      endsOn: "2027-08-28",
    });
  });

  it("does not treat an open assignment as overdue without a return date", () => {
    expect(isOpenLoanOverdue(null, NOW)).toBe(false);
    expect(isOpenLoanOverdue(undefined, NOW)).toBe(false);
    expect(isOpenLoanOverdue("2026-11-29", NOW)).toBe(false);
    expect(isOpenLoanOverdue("2026-11-28", NOW)).toBe(true);
  });
});
