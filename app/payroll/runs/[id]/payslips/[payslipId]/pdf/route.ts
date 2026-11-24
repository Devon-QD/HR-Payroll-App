import { NextResponse } from "next/server";

import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string; payslipId: string }>;
};

/**
 * PDF download uses the same Letter print layout as the print screen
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

  const { id, payslipId } = await params;
  return NextResponse.redirect(
    new URL(`/payroll/runs/${id}/payslips/${payslipId}/print`, _request.url),
  );
}
