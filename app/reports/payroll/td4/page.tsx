import type { Metadata } from "next";

import { Td4AnnualReturnView } from "@/src/modules/payroll/components/td4-annual-return-view";
import { getTd4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolveTd4Year } from "@/src/modules/payroll/lib/td4-download";

export const metadata: Metadata = { title: "TD4 and annual return" };
export const dynamic = "force-dynamic";

export default async function Td4Page({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const capabilities = await requirePayrollViewAccess();
  const { year } = await searchParams;
  const data = await getTd4AnnualReturn(resolveTd4Year(year));
  return <Td4AnnualReturnView data={data} canChange={capabilities.canAny("payroll.setup", "payroll.manage")} />;
}
