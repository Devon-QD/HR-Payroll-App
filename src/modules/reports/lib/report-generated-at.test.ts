import { describe, expect, it } from "vitest";

import { formatReportGeneratedAt } from "@/src/modules/reports/lib/report-print";

describe("formatReportGeneratedAt", () => {
  it("shows Trinidad time, not the server's UTC clock", () => {
    // 08:44 UTC is 04:44 in Trinidad (UTC-4, no daylight saving).
    const text = formatReportGeneratedAt(new Date("2026-12-04T08:44:00.000Z"));
    expect(text).toMatch(/4 Dec 2026/);
    expect(text).toMatch(/4:44/);
    expect(text).not.toMatch(/8:44/);
  });
  it("keeps the Trinidad date late in the evening (UTC is already tomorrow)", () => {
    expect(formatReportGeneratedAt(new Date("2026-12-05T01:30:00.000Z"))).toMatch(/4 Dec 2026/);
  });
});
