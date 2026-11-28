import type { Metadata } from "next";

import { StatutoryRemittanceKitView } from "@/src/modules/payroll/components/statutory-remittance-kit";
import { getStatutoryRemittanceKit } from "@/src/modules/payroll/data/get-statutory-remittance-kit";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Month-end remittance kit",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  month?: string;
}>;

export default async function StatutoryRemittanceKitPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requireReportAccess(
    findReportDefinition("statutory-remittance-kit")!,
  );
  const params = await searchParams;
  const data = await getStatutoryRemittanceKit({
    periodKey: typeof params.month === "string" ? params.month : undefined,
    actorUserId: capabilities.userId,
  });

  return (
    <StatutoryRemittanceKitView
      data={data}
      canManage={capabilities.can("payroll.manage")}
    />
  );
}
