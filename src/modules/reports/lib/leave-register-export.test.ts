import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { buildLeaveRegisterExportTables } from "@/src/modules/reports/lib/leave-register-export";
import { buildStyledReportXlsx } from "@/src/modules/reports/lib/export-xlsx";
import { frequencyOf, type ReportLeaveType } from "@/src/modules/reports/lib/leave-report-math";
import type { LeaveRegisterReport } from "@/src/modules/reports/data/get-leave-register-report";

const types: ReportLeaveType[] = [
  { id: "vac", code: "VAC", name: "Vacation Leave", category: "VACATION", isPaid: true, colour: "var(--leave-vacation)" },
  { id: "sick", code: "SICK", name: "Sick Leave", category: "SICK", isPaid: true, colour: "var(--leave-sick)" },
];

function row(id: string, leaveTypeId: string, start: string, days: number, booked = 0) {
  return {
    id, requestNumber: `LR-${id}`, employeeId: "e1", employeeNumber: "14", displayName: "Morgan Chen",
    departmentName: "Finance", leaveTypeId, isApproved: true, statusLabel: "Approved", approvedAt: null,
    approvedByName: null, totalDays: days, days: [], startDate: start, endDate: start,
    daysInPeriod: days, used: days - booked, booked, crossesEdge: false,
  };
}

function report(): LeaveRegisterReport {
  const rows = [row("2", "sick", "2026-05-04", 1), row("1", "vac", "2026-03-02", 5), row("3", "vac", "2026-12-28", 4, 4)];
  const empty = frequencyOf([], new Set());
  return {
    filters: { typeIds: [] }, employee: { id: "e1", displayName: "Morgan Chen", employeeNumber: "14" },
    periodLabel: "Contract year", period: { from: "2026-01-05", to: "2027-01-04" }, previousPeriod: null, rows, types, absences: [], monthly: [], months: [],
    people: [], sickByPerson: {}, canSeeSickPatterns: true,
    summaries: [
      { type: types[0]!, used: 5, booked: 4, requests: 2, previousUsed: null, yearEnd: null, frequency: empty,
        balance: { entitlement: 15, carriedForward: 2, adjustments: null, expired: null, available: 8 } },
      { type: types[1]!, used: 1, booked: 0, requests: 1, previousUsed: null, yearEnd: null, frequency: empty,
        balance: { entitlement: 14, carriedForward: null, adjustments: null, expired: null, available: 12 } },
    ],
  } as unknown as LeaveRegisterReport;
}

describe("leave register Excel", () => {
  it("lists leave by type, with one total line and the year's balance per type", () => {
    const [leave] = buildLeaveRegisterExportTables(report());
    expect(leave!.columns[0]!.header).toBe("Leave type");
    expect(leave!.rows.map((r) => r.leaveTypeName)).toEqual(["Vacation Leave", "Vacation Leave", "Sick Leave"]);
    expect(leave!.subtotalRows!.map((r) => [r.leaveTypeName, r.daysInPeriod, r.used, r.booked])).toEqual([
      ["Vacation Leave total", 9, 5, 4],
      ["Sick Leave total", 1, 1, 0],
    ]);
    expect(leave!.subtotalRows![0]!.balance).toBe("15 entitlement + 2 carried − 5 used − 4 booked = 8 left");
    expect(leave!.rowAccents).toEqual(["#00a182", "#00a182", "#b5338a"]);
  });

  it("does not write a sum that does not add up", () => {
    const [leave] = buildLeaveRegisterExportTables(report());
    // 14 − 1 is 13, but the balance says 12: give the figures, not a sum.
    expect(leave!.subtotalRows![1]!.balance).toBe("14 entitlement · 12 left");
  });

  it("colours each type's rows in the workbook", async () => {
    const buffer = await buildStyledReportXlsx({ tables: buildLeaveRegisterExportTables(report()) });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = book.getWorksheet("Leave")!;
    const cells: { value: string; edge?: string }[] = [];
    sheet.eachRow((r) => {
      const c = r.getCell(1);
      if (typeof c.value === "string" && /Leave/.test(c.value)) cells.push({ value: c.value, edge: c.border?.left?.color?.argb });
    });
    expect(cells.find((c) => c.value === "Vacation Leave")?.edge).toBe("FF2A78D6");
    expect(cells.find((c) => c.value === "Sick Leave total")?.edge).toBe("FFEB6834");
  });
});
