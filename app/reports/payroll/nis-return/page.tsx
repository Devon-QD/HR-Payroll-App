import type { Metadata } from "next";

import { NisMonthlyReturnView } from "@/src/modules/payroll/components/nis-monthly-return-view";
import { getNisMonthlyReturn } from "@/src/modules/payroll/data/get-nis-monthly-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = { title: "NIS monthly return" };
export const dynamic = "force-dynamic";

export default async function NisReturnPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requirePayrollViewAccess();
  const { period } = await searchParams;
  return <NisMonthlyReturnView data={await getNisMonthlyReturn(period)} />;
}
