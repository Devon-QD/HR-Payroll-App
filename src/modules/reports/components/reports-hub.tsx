import Link from "next/link";
import { PieChart } from "lucide-react";

import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { getReportMarks } from "@/src/modules/reports/data/get-report-marks";
import { REPORT_CATEGORY_LABELS, type ReportCategoryId } from "@/src/modules/reports/lib/report-category";
import { filterReportsForCapabilities } from "@/src/modules/reports/lib/report-definitions";
import { openedLabel, reportsDueSoon } from "@/src/modules/reports/lib/reports-hub";

import { ReportsFinder } from "./reports-finder";

export type ReportsHubParams = {
  query?: string;
  category?: string;
};

export async function ReportsHub({
  capabilities,
  params = {},
}: {
  capabilities: UserCapabilities;
  params?: ReportsHubParams;
}) {
  const accessible = filterReportsForCapabilities(capabilities);
  const today = todayIsoDate();
  const [marks, organizationId] = await Promise.all([getReportMarks(capabilities.userId), getSessionOrganizationId()]);
  const rules = organizationId ? payRulesOn((await getPayRules(organizationId)).versions, today) : null;
  const opened = new Map(marks.map((mark) => [mark.reportId, mark.openedAt]));
  const wide = capabilities.canAny("reports.view", "administration.view");
  const category = (Object.keys(REPORT_CATEGORY_LABELS) as ReportCategoryId[]).find((id) => id === params.category);

  return (
    <PageShell size="xl">
      <PageHeader
        title="Reports"
        description="Find it by name, or start from the ones you use"
        actions={
          wide ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" nativeButton={false} render={<Link href="/reports/overview" data-testid="overview-link" />}>
                Organisation overview
              </Button>
              <Button variant="outline" nativeButton={false} render={<Link href="/reports/insights" data-testid="insights-link" />}>
                <PieChart aria-hidden />
                Insights
              </Button>
            </div>
          ) : undefined
        }
      />
      {accessible.length === 0 ? (
        <HubEmptyState message="No reports are available for your role." />
      ) : (
        <ReportsFinder
          key={category ?? "all"}
          reports={accessible.map(({ id, title, description, href, category: group }) => {
            const at = opened.get(id);
            return { id, title, description, href, category: group, opened: openedLabel(at ? isoDateInTimeZone(at) : null, today) };
          })}
          due={rules ? reportsDueSoon(today, rules) : []}
          favourites={marks.filter((mark) => mark.isFavourite).map((mark) => mark.reportId)}
          category={category}
          query={params.query?.trim() ?? ""}
        />
      )}
    </PageShell>
  );
}
