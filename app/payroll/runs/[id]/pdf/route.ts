
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { relativeRedirect } from "@/src/lib/relative-redirect";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/**
 * Batch PDF download uses the same Letter print layout as batch print
 * (`PayslipDocument`). Browser Print → Save as PDF keeps layout and color identical.
 */
export async function GET(_request: Request, { params }: RouteContext) {
  const capabilities = await getUserCapabilities();
  if (
    !capabilities?.can("payroll.manage") &&
    !capabilities?.can("payroll.view")
  ) {
    return new Response("Not found", { status: 404 });
  }

  const { id } = await params;
  return relativeRedirect(`/payroll/runs/${id}/print`, 307);
}
