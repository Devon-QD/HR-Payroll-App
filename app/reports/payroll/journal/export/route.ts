import { journalFileResponse } from "@/src/modules/payroll/data/journal-file-response";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const dynamic = "force-dynamic";

/** Payroll journal file: `?period=YYYY-MM` or `?run=<id>`, `&format=generic|quickbooks|xero|xlsx`. */
export async function GET(request: Request) {
  const capabilities = await requirePayrollViewAccess();
  const params = new URL(request.url).searchParams;
  return journalFileResponse({ userId: capabilities.userId, periodKey: params.get("period"), runId: params.get("run"), format: params.get("format") });
}
