import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { FinalPayStatement } from "@/src/modules/payroll/components/final-pay-statement";
import { getFinalPayStatement } from "@/src/modules/payroll/data/get-final-pay";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = { title: "Final pay statement" };
export const dynamic = "force-dynamic";

export default async function FinalPayStatementPage({ params }: { params: Promise<{ caseId: string }> }) {
  const viewer = await requirePayrollViewAccess();
  const { caseId } = await params;
  const view = await getFinalPayStatement(await requireSessionOrganizationId(), { caseId });
  if (!view || view.employeeId === viewer.employeeId) notFound();
  return <FinalPayStatement view={view} closeHref={`/payroll/final-pay/${caseId}`} />;
}
