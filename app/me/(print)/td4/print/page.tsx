import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { Td4Statement } from "@/src/modules/payroll/components/td4-statement";
import { getOwnTd4Certificates } from "@/src/modules/payroll/data/get-td4-certificates";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print TD4" };
export const dynamic = "force-dynamic";

/** Print one of the employee's own issued TD4 certificates. */
export default async function MyTd4PrintPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("people.profile.view_own")) redirect("/");
  if (!capabilities.employeeId) redirect("/me");
  const { id } = await searchParams;
  const cert = (await getOwnTd4Certificates(capabilities.employeeId)).find((row) => row.id === id && row.status === "ISSUED");
  if (!cert || !cert.figures) notFound();
  return (
    <ReportPrintPage title={`TD4 ${cert.incomeYear}`} metaLines={[`Employer BIR ${cert.figures.employerBirNumber || "—"} · ${cert.figures.employerPayeNumber || "—"}`]}>
      <Td4Statement record={cert.figures} />
    </ReportPrintPage>
  );
}
