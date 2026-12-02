import { describe, expect, it, vi } from "vitest";

// The capability lists live beside server loaders; no database is needed.
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { REPORTS_NAV_PERMISSIONS } from "@/src/config/navigation.config";
import { REPORT_DEFINITIONS } from "@/src/modules/reports/lib/report-definitions";

/** Navigation is shown only for pages the viewer can open, and vice versa. */
describe("sidebar access matches page access", () => {
  it("Reports shows for exactly the permissions that open a report", () => {
    const fromReports = new Set<string>(["reports.view"]);
    for (const report of REPORT_DEFINITIONS) {
      for (const code of report.permissions) fromReports.add(code);
    }
    expect([...REPORTS_NAV_PERMISSIONS].sort()).toEqual([...fromReports].sort());
  });
});
