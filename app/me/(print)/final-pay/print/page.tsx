import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { FinalPayStatement } from "@/src/modules/payroll/components/final-pay-statement";
import { getFinalPayStatement } from "@/src/modules/payroll/data/get-final-pay";

export const metadata: Metadata = { title: "Final pay statement" };
export const dynamic = "force-dynamic";

/** The leaver's own, once the payslip it came from is released to them. */
export default async function MyFinalPayStatementPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) redirect("/me");
  const view = await getFinalPayStatement(await requireSessionOrganizationId(), { employeeId: capabilities.employeeId });
  if (!view?.released) notFound();
  return <FinalPayStatement view={view} closeHref="/me/payslips" />;
}
