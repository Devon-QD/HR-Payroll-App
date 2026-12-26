import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { FinalPayWorkspace } from "@/src/modules/payroll/components/final-pay-workspace";
import { getFinalPayView } from "@/src/modules/payroll/data/get-final-pay";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { PAYROLL_SHELL_SIZE } from "@/src/modules/payroll/lib/payroll-shell";

export const metadata: Metadata = { title: "Final pay" };
export const dynamic = "force-dynamic";

export default async function FinalPayPage({ params }: { params: Promise<{ caseId: string }> }) {
  const viewer = await requirePayrollViewAccess();
  const { caseId } = await params;
  const view = await getFinalPayView(await requireSessionOrganizationId(), caseId, viewer);
  if (!view) notFound();
  return (
    <BreadcrumbLabelOverridesProvider labels={{ [`/payroll/final-pay/${caseId}`]: view.name }}>
      <PageShell size={PAYROLL_SHELL_SIZE}>
        <FinalPayWorkspace view={view} />
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
