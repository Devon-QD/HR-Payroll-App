import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { prisma } from "@/lib/prisma";
import { getHoursMonth, monthBounds } from "@/src/modules/payroll/data/get-time-sheets";
import { holidayNames } from "@/src/modules/payroll/data/get-period-hours";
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
  const sheet = book.addWorksheet("Hours", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  sheet.columns = [
    { header: "Employee number", width: 17, style: { numFmt: "@" } },
    { header: "Name", width: 26 },
    ...days.map((date) => {
      const weekday = WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
      return { header: `${weekday} ${Number(date.slice(8))}`, width: 7.5, style: { numFmt: "0.##" } };
    }),
    { header: "Total", width: 9 },
  ];
  sheet.getRow(1).font = { bold: true };
  people.forEach((person, index) => {
    const row = index + 2;
    sheet.addRow([person.number, person.name, ...days.map((date) => hoursOf.get(`${person.employeeId}:${date}`) ?? null)]);
    const first = sheet.getColumn(3).letter;
    const last = sheet.getColumn(days.length + 2).letter;
    sheet.getCell(row, days.length + 3).value = { formula: `SUM(${first}${row}:${last}${row})` };
  });
  days.forEach((date, index) => {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const holiday = holidays.get(date);
    if (weekday === 0 || weekday === 6 || holiday) {
      sheet.getColumn(index + 3).eachCell({ includeEmpty: true }, (cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: holiday ? "FFFDE68A" : "FFE2E8F0" } };
      });
    }
    if (holiday) sheet.getCell(1, index + 3).note = holiday;
  });
  const notes = book.addWorksheet("How to fill it in");
  notes.columns = [{ header: `Hours for ${bounds.name}`, width: 100 }];
  notes.getRow(1).font = { bold: true };
  for (const line of [
    "Type the hours worked each day under the day, for example 8, 7.5 or 7:30. Leave a day blank for no hours.",
    "Each person's whole month is replaced by their row. People not in the file keep the hours they have.",
    "Hours already approved or waiting for approval are not changed by a file.",
    "Grey columns are weekends; yellow columns are public holidays (the heading has the name).",
    "Keep the Employee number column. Name and Total are for you and are not read.",
    "A file with Employee number, Date and Hours columns (one row per day) is read too.",
  ]) notes.addRow([line]);
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="hours-${bounds.periodKey}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
