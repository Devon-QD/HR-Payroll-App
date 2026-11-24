import { ClipboardList } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubEmptyState,
  HubPanel,
  HubShortcutGrid,
  HubShortcutLink,
} from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  filterReportsForCapabilities,
  REPORT_CATEGORY_LABELS,
  type ReportCategoryId,
  type ReportDefinition,
} from "@/src/modules/reports/lib/report-definitions";

const CATEGORY_ORDER: ReportCategoryId[] = [
  "payroll",
  "people",
  "administration",
];

function groupReports(reports: ReportDefinition[]) {
  const grouped: Record<ReportCategoryId, ReportDefinition[]> = {
    payroll: [],
    people: [],
    administration: [],
  };

  for (const report of reports) {
    grouped[report.category].push(report);
  }

  return grouped;
}

export function ReportsHub({
  capabilities,
}: {
  capabilities: UserCapabilities;
}) {
  const accessible = filterReportsForCapabilities(capabilities);
  const grouped = groupReports(accessible);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Reports"
        description="Operational reports across payroll, people, and administration. Posted payroll totals use frozen payslip snapshots only."
      />

      <HubPanel className="text-sm text-muted-foreground">
        <p>
          Reports are grouped by area under{" "}
          <code className="text-foreground">/reports/payroll/…</code> and{" "}
          <code className="text-foreground">/reports/people/…</code>. Each report
          supports CSV and styled XLSX download; audit export is on the
          administration audit trail.
        </p>
      </HubPanel>

      {accessible.length === 0 ? (
        <HubEmptyState message="No reports are available for your role." />
      ) : (
        CATEGORY_ORDER.map((category) => {
          const reports = grouped[category];
          if (reports.length === 0) {
            return null;
          }

          return (
            <section key={category} className="space-y-4">
              <div className="flex items-center gap-2">
                <SectionHeading icon={ClipboardList}>
                  {REPORT_CATEGORY_LABELS[category]}
                </SectionHeading>
              </div>

              <HubShortcutGrid>
                {reports.map((report) => (
                  <HubShortcutLink
                    key={report.id}
                    href={report.href}
                    label={report.title}
                    description={report.description}
                    icon={report.icon}
                  />
                ))}
              </HubShortcutGrid>
            </section>
          );
        })
      )}
    </PageShell>
  );
}
