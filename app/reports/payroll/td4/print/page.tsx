import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { getTd4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { getTd4CertificateById } from "@/src/modules/payroll/data/get-td4-certificates";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolveTd4Year } from "@/src/modules/payroll/lib/td4-download";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import { Td4Statement } from "@/src/modules/payroll/components/td4-statement";

export const metadata: Metadata = { title: "Print TD4 statements" };
export const dynamic = "force-dynamic";

/** One page per employee: the TD4 figures, for checking (IRD's template is the certificate). */
export default async function Td4PrintPage({ searchParams }: { searchParams: Promise<{ year?: string; certificate?: string }> }) {
  await requirePayrollViewAccess();
  const { year, certificate } = await searchParams;
  if (certificate) {
    // One stored certificate (any version), exactly as frozen.
    const cert = await getTd4CertificateById(certificate);
    if (!cert || !cert.figures) notFound();
    const label = `${cert.status === "DRAFT" ? "DRAFT · " : cert.status === "SUPERSEDED" ? "SUPERSEDED · " : ""}version ${cert.version}`;
    return (
      <ReportPrintPage title={`TD4 ${cert.incomeYear} · ${cert.figures.employeeName}`} metaLines={[label, `Employer BIR ${cert.figures.employerBirNumber || "—"} · ${cert.figures.employerPayeNumber || "—"}`]}>
        <Td4Statement record={cert.figures} />
      </ReportPrintPage>
    );
  }
  const data = await getTd4AnnualReturn(resolveTd4Year(year));
  return (
    <ReportPrintPage title={`TD4 statements ${data.year}`} metaLines={[`Employer: ${data.employer.tradeName}`, `BIR ${data.employer.birNumber || "not set"} · ${data.employer.payeNumber || "PAYE account not set"}`]}>
      {data.records.map((record) => (
        <Td4Statement key={record.employeeId} record={record} />
      ))}
    </ReportPrintPage>
  );
}
