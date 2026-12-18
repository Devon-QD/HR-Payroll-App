import type { Metadata } from "next";

import { UsageReportView } from "@/src/modules/consumables/components/usage-report-view";
import { getUsageReport, parseUsagePeriod } from "@/src/modules/consumables/data/get-usage-report";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Consumables usage" };
export const dynamic = "force-dynamic";

type Search = Promise<{ period?: string; from?: string; to?: string }>;

export default async function SuppliesUsageReportPage({ searchParams }: { searchParams: Search }) {
  await requireReportAccess(findReportDefinition("supplies-usage")!);
  const [params, organizationId] = await Promise.all([searchParams, getSessionOrganizationId()]);
  if (!organizationId) notFound();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());
  const period = parseUsagePeriod(params, today);
  const data = await getUsageReport(organizationId, period);
  const query = new URLSearchParams(
    period.key === "custom" ? { period: "custom", from: period.from, to: period.to } : { period: period.key },
  ).toString();
  return <UsageReportView data={data} periodKey={period.key} query={query} />;
}
