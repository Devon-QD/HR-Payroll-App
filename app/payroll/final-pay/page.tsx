import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { listFinalPays } from "@/src/modules/payroll/data/get-final-pay";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { PAYROLL_SHELL_SIZE } from "@/src/modules/payroll/lib/payroll-shell";

export const metadata: Metadata = { title: "Final pay" };
export const dynamic = "force-dynamic";

/** Everybody leaving, and where their final pay is. Reached from the leaving page, To do and pay runs. */
export default async function FinalPayListPage() {
  const viewer = await requirePayrollViewAccess();
  const rows = await listFinalPays(await requireSessionOrganizationId(), viewer);
  return (
    <PageShell size={PAYROLL_SHELL_SIZE}>
      <PageHeader title="Payroll" section="Final pay" description="People who are leaving and where their final pay is." />
      <DataTable
        caption="Final pay"
        rows={rows}
        getRowId={(row) => row.caseId}
        rowHref={(row) => `/payroll/final-pay/${row.caseId}`}
        rowLabel={(row) => `Final pay of ${row.name}`}
        url={{ basePath: "/payroll/final-pay", params: {} }}
        empty={<HubEmptyState message="Nobody is leaving. When an exit is started in People, that person's final pay shows here." />}
        columns={[
          { id: "name", header: "Name", cell: (row) => <><span className="font-medium">{row.name}</span><span className="block text-xs text-muted-foreground">{row.employeeNumber}</span></> },
          { id: "lastDay", header: "Last working day", cell: (row) => (row.lastDay ? formatDisplayDate(row.lastDay) : "Not set yet") },
          { id: "state", header: "Where it is", cell: (row) => <Badge variant={row.tone}>{row.state}</Badge> },
        ]}
      />
    </PageShell>
  );
}
