import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getStoredPayslip } from "@/src/modules/payroll/data/get-stored-payslip";
import {
  renderPayslipPdfs,
  resolvePayslipPdfOrigin,
} from "@/src/modules/payroll/lib/render-payslip-pdfs";
import { relativeRedirect } from "@/src/lib/relative-redirect";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type RouteContext = {
  params: Promise<{ id: string; payslipId: string }>;
};

/**
 * Branded Letter PDF for one payslip — same Playwright path as ZIP export
 * (print layout + org watermark). Falls back to the print screen only when
 * Chromium cannot launch.
 */
export async function GET(request: Request, { params }: RouteContext) {
  const capabilities = await getUserCapabilities();
  if (
    !capabilities?.can("payroll.manage") &&
    !capabilities?.can("payroll.view")
  ) {
    return new Response("Not found", { status: 404 });
  }

  const { id: payRunId, payslipId } = await params;
  const stored = await getStoredPayslip(payslipId);
  if (!stored || stored.payRunId !== payRunId) {
    return new Response("We couldn't find this payslip. It may have been deleted — refresh the page.", { status: 404 });
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  if (!cookieHeader.trim()) {
    return new Response("Authentication required.", { status: 401 });
  }

  try {
    const [pdf] = await renderPayslipPdfs({
      origin: resolvePayslipPdfOrigin(request),
      payRunId,
      cookieHeader,
      documents: [
        {
          payslipId: stored.id,
          employeeNumber: stored.payslip.employee.employeeNumber,
          employeeName: stored.payslip.employee.displayName,
          periodKey: stored.periodKey,
          periodName: stored.periodName,
        },
      ],
    });

    if (!pdf) {
      return new Response("The payslip PDF couldn't be made. Please try again.", { status: 500 });
    }

    return new Response(new Uint8Array(pdf.bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.bytes.byteLength),
        "Content-Disposition": `attachment; filename="${pdf.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The payslip PDF couldn't be made. Please try again.";
    // Chromium missing in some envs — send officers to the branded print view.
    if (/playwright|chromium/i.test(message)) {
      return relativeRedirect(
        `/payroll/runs/${payRunId}/payslips/${payslipId}/print`,
        302,
      );
    }
    return new Response(message, { status: 500 });
  }
}
