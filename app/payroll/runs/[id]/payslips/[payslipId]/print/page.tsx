import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PayslipPrintView } from "@/src/modules/payroll/components/payslip-print-view";
import { getStoredPayslip } from "@/src/modules/payroll/data/get-stored-payslip";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Print payslip",
};

export const dynamic = "force-dynamic";

type StoredPayslipPrintPageProps = {
  params: Promise<{ id: string; payslipId: string }>;
  searchParams: Promise<{ pdf?: string }>;
};

export default async function StoredPayslipPrintPage({
  params,
  searchParams,
}: StoredPayslipPrintPageProps) {
  await requirePayrollViewAccess();
  const { id, payslipId } = await params;
  const { pdf } = await searchParams;
  const result = await getStoredPayslip(payslipId);

  if (!result || result.payRunId !== id) {
    notFound();
  }

  return (
    <PayslipPrintView
      payslip={result.payslip}
      meta={result.meta}
      ytd={result.ytd}
      ytdBreakdown={result.ytdBreakdown}
      projectedTaxYearPosition={result.projectedTaxYearPosition}
      isOfficial={result.isPosted}
      closeHref={`/payroll/runs/${id}/payslips/${payslipId}`}
      pdfHref={
        pdf === "1"
          ? null
          : `/payroll/runs/${id}/payslips/${payslipId}/pdf`
      }
      hideToolbar={pdf === "1"}
    />
  );
}
