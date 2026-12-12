import type { Metadata } from "next";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { requireCapability, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { buildReport, reportPeriod } from "@/src/modules/registry/data/report-view";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { LABEL } from "@/src/modules/registry/components/ui";

export const metadata: Metadata = { title: "Registry reports" };
export const dynamic = "force-dynamic";

export default async function RegistryReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [viewer, params] = await Promise.all([requireRegistryViewer(), searchParams]);
  requireCapability(viewer, "reports");
  const { from, to } = reportPeriod(params);
  const sections = await buildReport(viewer, from, to);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Registry reports"
        description={`${formatDisplayDate(from)} to ${formatDisplayDate(to)}. Counts cover the references you can see.`}
        actions={
          viewer.canExport ? (
            <PageActionsEnd>
              <ReportDownloadButton size="sm" href={`/registry/reports/export?from=${from}&to=${to}&format=xlsx`} />
              <Button size="sm" variant="outline" nativeButton={false} render={<a href={`/registry/reports/export?from=${from}&to=${to}`} />}>
                <Download />
                Download CSV
              </Button>
            </PageActionsEnd>
          ) : null
        }
      />
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <label className={LABEL}>
          From
          <Input type="date" name="from" defaultValue={from} className="mt-1.5" />
        </label>
        <label className={LABEL}>
          To
          <Input type="date" name="to" defaultValue={to} className="mt-1.5" />
        </label>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>
      <div className="grid gap-4 md:grid-cols-2" data-testid="registry-report">
        {sections.map((section) => (
          <CalmCard key={section.title} title={section.title}>
            {section.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">None in this period.</p>
            ) : (
              <dl className="divide-y text-sm">
                {section.rows.map((row) => (
                  <div key={row.label} className="flex justify-between gap-4 py-1.5">
                    <dt>{row.label}</dt>
                    <dd className="font-medium tabular-nums">{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </CalmCard>
        ))}
      </div>
    </PageShell>
  );
}
