import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { prisma } from "@/lib/prisma";
import { getHoursMonth, monthBounds } from "@/src/modules/payroll/data/get-time-sheets";
import { holidayNames } from "@/src/modules/payroll/data/get-period-hours";
import { getCorporateReportBranding } from "@/src/modules/reports/data/get-corporate-report-branding";
import { addReportSheets } from "@/src/modules/reports/lib/export-xlsx";
import { corporatePalette, styleCorporatePlainSheet } from "@/src/lib/xlsx-corporate-report";
import { monthDays } from "@/src/modules/payroll/lib/time-sheet-rules";

export const dynamic = "force-dynamic";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * The month's hours as a spreadsheet: one row per person paid by the day or
 * the hour, one column per day, with any hours already entered. Fill it in
 * and upload it on the Hours page.
 */
export async function GET(request: Request) {
  const session = await requireActor("payroll.manage");
  const organizationId = session.ok ? await getSessionOrganizationId() : null;
  if (!organizationId) return new Response("Not found", { status: 404 });
  const bounds = monthBounds(new URL(request.url).searchParams.get("month") ?? "");
  if (!bounds) return new Response("Pick a month", { status: 400 });
  const days = monthDays(bounds.periodKey);
  const [people, holidays] = await Promise.all([
    getHoursMonth(organizationId, bounds.periodKey),
    holidayNames(organizationId, days[0]!, days.at(-1)!),
  ]);
  const entries = await prisma.timeEntry.findMany({
    where: { timeSheet: { organizationId, periodKey: bounds.periodKey, employeeId: { in: people.map((person) => person.employeeId) } } },
    select: { date: true, hours: true, timeSheet: { select: { employeeId: true } } },
  });
  const hoursOf = new Map(entries.map((entry) => [`${entry.timeSheet.employeeId}:${entry.date.toISOString().slice(0, 10)}`, Number(entry.hours.toString())]));

  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Hours");
  const branding = await getCorporateReportBranding(organizationId);
  sheet.columns = [
    { header: "Employee number", width: 20, style: { numFmt: "@" } },
    { header: "Name", width: 26 },
    ...days.map((date) => {
      const weekday = WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
      return { header: `${weekday} ${Number(date.slice(8))}`, width: 9, style: { numFmt: "0.##" } };
    }),
    { header: "Total", width: 11 },
  ];
  people.forEach((person, index) => {
    const row = index + 2;
    sheet.addRow([person.number, person.name, ...days.map((date) => hoursOf.get(`${person.employeeId}:${date}`) ?? null)]);
    const first = sheet.getColumn(3).letter;
    const last = sheet.getColumn(days.length + 2).letter;
    sheet.getCell(row, days.length + 3).value = { formula: `SUM(${first}${row}:${last}${row})` };
  });
  // Headings stay on row 1: the upload reads them there.
  styleCorporatePlainSheet(sheet, {
    palette: corporatePalette(branding.primaryColor),
    columnCount: days.length + 3,
    rowCount: people.length,
    frozenColumns: 2,
  });
  days.forEach((date, index) => {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const holiday = holidays.get(date);
    if (weekday === 0 || weekday === 6 || holiday) {
      sheet.getColumn(index + 3).eachCell({ includeEmpty: true }, (cell, row) => {
        // Weekend headings keep the heading colour; holidays stand out there too.
        if (row === 1 && !holiday) return;
        if (row === 1) cell.font = { ...cell.font, color: { argb: "FF0F172A" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: holiday ? "FFFDE68A" : "FFE2E8F0" } };
      });
    }
    if (holiday) sheet.getCell(1, index + 3).note = holiday;
  });
  const instructions = [
    { topic: "Hours each day", text: "Type the hours worked each day under the day, for example 8, 7.5 or 7:30. Leave a day blank for no hours." },
    { topic: "Whole month", text: "Each person's whole month is replaced by their row. People not in the file keep the hours they have." },
    { topic: "Approved hours", text: "Hours already approved or waiting for approval are not changed by a file." },
    { topic: "Colours", text: "Grey columns are weekends; yellow columns are public holidays (the heading has the name)." },
    { topic: "Columns", text: "Keep the Employee number column. Name and Total are for you and are not read." },
    { topic: "Another layout", text: "A file with Employee number, Date and Hours columns (one row per day) is read too." },
  ];
  addReportSheets(
    book,
    [
      {
        title: "How to fill it in",
        metadata: [{ label: "Period", value: `Hours for ${bounds.name}` }],
        columns: [
          { header: "About", key: "topic", width: 20 },
          { header: "What to do", key: "text", width: 90 },
        ],
        countLabel: null,
        rows: instructions,
      },
    ],
    { branding },
  );
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="hours-${bounds.periodKey}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
