import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { REPORT_DEFINITIONS } from "@/src/modules/reports/lib/report-definitions";
import { findReports, FIRST_REPORTS, firstReports, openedLabel, reportsDueSoon, shortReportTitle } from "./reports-hub";

describe("reportsDueSoon", () => {
  it("shows this month's filing and the TD4 before the year end", () => {
    expect(reportsDueSoon("2026-12-25", {})).toEqual([
      { reportId: "nis-monthly-return", detail: "December · due 15 January" },
      { reportId: "statutory-remittance-kit", detail: "December · due 15 January" },
      { reportId: "td4-annual-return", detail: "2026 · due 28 February" },
    ]);
  });
  it("keeps last month's filing until its day has passed, on the day set in Pay rules", () => {
    expect(reportsDueSoon("2027-01-15", {})[0]!.detail).toBe("December · due 15 January");
    expect(reportsDueSoon("2027-01-16", {})[0]!.detail).toBe("January · due 15 February");
    expect(reportsDueSoon("2027-01-16", { filingDueDay: 20 })[0]!.detail).toBe("December · due 20 January");
  });
  it("leaves the TD4 out while it is far away", () => {
    expect(reportsDueSoon("2026-06-10", {}).map((row) => row.reportId)).not.toContain("td4-annual-return");
  });
});

describe("finding a report", () => {
  const find = (typed: string) => findReports(REPORT_DEFINITIONS, typed, (category) => category).map((report) => report.id);
  it("finds by name first, then by what it is for", () => {
    expect(find("sick leave")[0]).toMatch(/^sick-leave/);
    expect(find("NIS")).toEqual(expect.arrayContaining(["nis-monthly-return", "employee-nis-detail"]));
    expect(find("nothing like this")).toEqual([]);
  });
  it("puts the usual ones first and only names reports that exist", () => {
    const ids = REPORT_DEFINITIONS.map((report) => report.id);
    expect(FIRST_REPORTS.filter((id) => !ids.includes(id))).toEqual([]);
    expect(firstReports(REPORT_DEFINITIONS.filter((report) => report.category === "people"))[0]!.id).toBe("leave-register");
  });
  it("drops the form numbers from a short name", () => {
    expect(shortReportTitle("NIS monthly return (NI 184 / NI 187)")).toBe("NIS monthly return");
    expect(shortReportTitle("Posted payroll")).toBe("Posted payroll");
  });
});

it("says when a report was last opened", () => {
  expect([openedLabel(null, "2026-12-25"), openedLabel("2026-12-25", "2026-12-25"), openedLabel("2026-12-24", "2026-12-25"), openedLabel("2026-12-18", "2026-12-25"), openedLabel("2025-12-18", "2026-12-25")]).toEqual([
    "Not opened yet", "Opened today", "Opened yesterday", "Opened 18 December", "Opened 18 December 2025",
  ]);
});
