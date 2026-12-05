import { td4FileResponse } from "@/src/modules/payroll/data/td4-file-response";

export const dynamic = "force-dynamic";

/** TD4 e-Tax upload file (no header row). */
export async function GET(request: Request) {
  return td4FileResponse(request, "etax");
}
