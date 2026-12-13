import type { Metadata } from "next";

import { PolicyComplianceReportView } from "@/src/modules/reports/components/policy-compliance-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { getPolicyCompliance } from "@/src/modules/signoff/data/get-policy-compliance";

export const metadata: Metadata = { title: "Policy acknowledgements" };
export const dynamic = "force-dynamic";

export default async function PolicyReportPage({ searchParams }: { searchParams: Promise<{ policy?: string; show?: string }> }) {
  await requireReportAccess(findReportDefinition("policy-compliance")!);
  return <PolicyComplianceReportView report={await getPolicyCompliance(await searchParams)} />;
}
