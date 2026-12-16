import { todayIsoDate } from "@/src/lib/today";
import { getPeopleDirectoryPage } from "@/src/modules/hr/data/get-people-directory-page";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { buildPeopleDirectoryExportTable } from "@/src/modules/hr/lib/people-directory-export";
import { reportXlsxResponse } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

/** The People directory as Excel: everyone the page lists, unpaged. */
export async function GET(request: Request) {
  const capabilities = await requirePeopleDirectoryAccess();
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const { data, filters, attention } = await getPeopleDirectoryPage(capabilities, params, { unpaged: true });
  const today = todayIsoDate();

  return reportXlsxResponse({
    tables: [buildPeopleDirectoryExportTable(data.employees, filters, today, attention)],
    fileNameBase: `people-${today}`,
  });
}
