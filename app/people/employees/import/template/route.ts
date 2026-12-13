import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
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
  const bold = { bold: true };
  const people = book.addWorksheet("People", { views: [{ state: "frozen", ySplit: 1 }] });
  // Text, so Excel keeps leading zeros in NIS, BIR and ID numbers.
  people.columns = PEOPLE_COLUMNS.map((c) => ({ header: c.label, width: Math.max(16, c.label.length + 3), style: { numFmt: "@" } }));
  people.getRow(1).font = bold;
  const notes = book.addWorksheet("How to fill it in");
  notes.columns = [{ header: "Column", width: 32 }, { header: "Needed", width: 10 }, { header: "Note", width: 80 }];
  notes.getRow(1).font = bold;
  for (const c of PEOPLE_COLUMNS) notes.addRow([c.label, "required" in c ? "Yes" : "", "help" in c ? c.help : ""]);
  const jobs = book.addWorksheet("Departments and positions");
  jobs.columns = [{ header: "Department", width: 36 }, { header: "Position", width: 44 }];
  jobs.getRow(1).font = bold;
  for (const d of departments) for (const title of d.positions.length ? d.positions.map((p) => p.title) : [""]) jobs.addRow([d.name, title]);
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="people-to-import.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
