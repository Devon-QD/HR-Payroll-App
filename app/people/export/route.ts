import { todayIsoDate } from "@/src/lib/today";
import { getEmployees } from "@/src/modules/hr/data/get-employees";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { buildPeopleDirectoryExportTable } from "@/src/modules/hr/lib/people-directory-export";
import { parsePeopleDirectorySearchParams } from "@/src/modules/hr/lib/people-directory-params";
import { reportXlsxResponse } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

/** The People directory as Excel: everyone the page lists, unpaged. */
export async function GET(request: Request) {
  const capabilities = await requirePeopleDirectoryAccess();
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const filters = parsePeopleDirectorySearchParams(params, {
    canIncludeBoard: capabilities.can("people.manage"),
  });
  const data = await getEmployees(filters, { unpaged: true });
  const today = todayIsoDate();

  return reportXlsxResponse({
    tables: [buildPeopleDirectoryExportTable(data.employees, filters, today)],
    fileNameBase: `people-${today}`,
  });
}
