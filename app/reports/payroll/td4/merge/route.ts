import { td4FileResponse } from "@/src/modules/payroll/data/td4-file-response";

export const dynamic = "force-dynamic";

/** TD4 mail-merge file for IRD's Word template (header row of merge fields). */
export async function GET(request: Request) {
  return td4FileResponse(request, "merge");
}
