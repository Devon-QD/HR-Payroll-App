import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RateVersionDeleteSection } from "@/src/modules/payroll/components/rate-version-delete-section";
import { getSessionRateVersionUsage } from "@/src/modules/payroll/data/rate-version-usage";
import { GratuityPolicyForm } from "@/src/modules/payroll/components/gratuity-policy-form";
import { getGratuityPolicy } from "@/src/modules/payroll/data/get-gratuity-policy";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Edit gratuity policy",
};

export const dynamic = "force-dynamic";

type EditGratuityPageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditGratuityPolicyPage({
  params,
}: EditGratuityPageProps) {
  await requirePayrollManageAccess();
  const { id } = await params;
  const policy = await getGratuityPolicy(id);

  if (!policy) {
    notFound();
  }

  const usage = await getSessionRateVersionUsage("gratuityPolicy", id);

  return (
    <>
      <GratuityPolicyForm policy={policy} canManage />
      <RateVersionDeleteSection
        kind="gratuityPolicy"
        versionKey={id}
        label={usage.version?.label ?? "Gratuity policy"}
        blockedReason={usage.blockedReason}
      />
    </>
  );
}
