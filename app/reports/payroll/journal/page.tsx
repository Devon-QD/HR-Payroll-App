import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PayrollJournalView } from "@/src/modules/payroll/components/payroll-journal-view";
import { getPayrollJournal } from "@/src/modules/payroll/data/get-payroll-journal";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = { title: "Payroll journal" };
export const dynamic = "force-dynamic";

export default async function PayrollJournalPage({ searchParams }: { searchParams: Promise<{ period?: string; run?: string }> }) {
  await requirePayrollViewAccess();
  const { period, run } = await searchParams;
  const data = await getPayrollJournal({ periodKey: period, runId: run || null });
  if (!data) notFound();
  return <PayrollJournalView data={data} />;
}
