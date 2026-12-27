import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getCorporateReportBranding } from "@/src/modules/reports/data/get-corporate-report-branding";
import { addReportSheets } from "@/src/modules/reports/lib/export-xlsx";
import { corporatePalette, styleCorporatePlainSheet } from "@/src/lib/xlsx-corporate-report";
import { PEOPLE_COLUMNS } from "@/src/modules/hr/lib/people-import";

export const dynamic = "force-dynamic";

/** An empty file with the right headings, and this organisation's own departments and positions. */
export async function GET() {
  const session = await requireActor("people.manage");
  const organizationId = session.ok ? await getSessionOrganizationId() : null;
  if (!organizationId) return new Response("Not found", { status: 404 });
  const departments = await prisma.department.findMany({
    where: { organizationId, isActive: true },
    orderBy: { name: "asc" },
    select: { name: true, positions: { where: { isActive: true }, orderBy: { title: "asc" }, select: { title: true } } },
  });
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  const branding = await getCorporateReportBranding(organizationId);
  const people = book.addWorksheet("People");
  // Text, so Excel keeps leading zeros in NIS, BIR and ID numbers.
  people.columns = PEOPLE_COLUMNS.map((c) => ({ header: c.label, width: Math.max(16, c.label.length + 5), style: { numFmt: "@" } }));
  // Headings stay on row 1: the upload reads them there.
  styleCorporatePlainSheet(people, {
    palette: corporatePalette(branding.primaryColor),
    columnCount: PEOPLE_COLUMNS.length,
    rowCount: 0,
    frozenColumns: 0,
  });
  const metadata = [{ label: "For", value: "People to import" }];
  addReportSheets(
    book,
    [
      {
        title: "How to fill it in",
        countLabel: null,
        metadata,
        columns: [
          { header: "Column", key: "column", width: 32 },
          { header: "Needed", key: "needed", width: 10 },
          { header: "Note", key: "note", width: 60 },
        ],
        rows: PEOPLE_COLUMNS.map((c) => ({
          column: c.label,
          needed: "required" in c ? "Yes" : "",
          note: "help" in c ? c.help : "",
        })),
      },
      {
        title: "Departments and positions",
        metadata,
        columns: [
          { header: "Department", key: "department", width: 36 },
          { header: "Position", key: "position", width: 44 },
        ],
        emptyMessage: "No departments yet.",
        rows: departments.flatMap((d) =>
          (d.positions.length ? d.positions.map((p) => p.title) : [""]).map((position) => ({
            department: d.name,
            position,
          })),
        ),
      },
    ],
    { branding },
  );
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="people-to-import.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
