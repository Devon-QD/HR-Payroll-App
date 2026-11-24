import JSZip from "jszip";

import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getPayRunBatchPrint } from "@/src/modules/payroll/data/get-stored-payslip";
import { buildPayslipBatchZipFileName } from "@/src/modules/payroll/lib/payslip-pdf-filename";
import { renderPayslipPdfs } from "@/src/modules/payroll/lib/render-payslip-pdfs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Large runs need time for sequential Chromium PDF renders. */
export const maxDuration = 300;

type RouteContext = {
  params: Promise<{ id: string }>;
};

function resolveOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedHost) {
    const proto =
      forwardedProto?.split(",")[0]?.trim() ||
      (url.protocol === "https:" ? "https" : "http");
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}

function uniquePdfFileName(fileName: string, usedNames: Set<string>): string {
  if (!usedNames.has(fileName)) {
    return fileName;
  }
  const stem = fileName.replace(/\.pdf$/i, "");
  let suffix = 2;
  while (usedNames.has(`${stem}-${suffix}.pdf`)) {
    suffix += 1;
  }
  return `${stem}-${suffix}.pdf`;
}

/**
 * Download all included payslips as a ZIP of individual Letter PDFs
 * (one file per employee). Uses the same print layout as single-slip print.
 */
export async function GET(request: Request, { params }: RouteContext) {
  const capabilities = await getUserCapabilities();
  if (
    !capabilities?.can("payroll.manage") &&
    !capabilities?.can("payroll.view")
  ) {
    return new Response("Not found", { status: 404 });
  }

  const { id: payRunId } = await params;
  const batch = await getPayRunBatchPrint(payRunId);
  if (!batch) {
    return new Response("Posted pay run not found.", { status: 404 });
  }

  if (batch.documents.length === 0) {
    return new Response("No included payslips to download.", { status: 400 });
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  if (!cookieHeader.trim()) {
    return new Response("Authentication required.", { status: 401 });
  }

  let pdfs;
  try {
    pdfs = await renderPayslipPdfs({
      origin: resolveOrigin(request),
      payRunId,
      cookieHeader,
      documents: batch.documents.map((doc) => ({
        payslipId: doc.id,
        employeeNumber: doc.employeeNumber,
        employeeName: doc.employeeName,
        periodKey: batch.periodKey,
        periodName: batch.periodName,
      })),
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to generate payslip PDFs.";
    return new Response(message, { status: 500 });
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();
  for (const pdf of pdfs) {
    const fileName = uniquePdfFileName(pdf.fileName, usedNames);
    usedNames.add(fileName);
    zip.file(fileName, pdf.bytes);
  }

  const zipBytes = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  const zipName = buildPayslipBatchZipFileName(batch.runNumber);

  return new Response(new Uint8Array(zipBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(zipBytes.byteLength),
      "Content-Disposition": `attachment; filename="${zipName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
