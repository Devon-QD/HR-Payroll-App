import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { getRequisitionTypeId } from "@/src/modules/inventory/data/get-reorder";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { REQUISITION_STATUS_LABELS, capabilityOn } from "@/src/modules/registry/lib/registry-rules";
import { listApprovalsFor, listMyRequisitions } from "@/src/modules/registry/services/registry-requisitions";

export const metadata: Metadata = { title: "Requisition approvals" };
export const dynamic = "force-dynamic";

export default async function RequisitionApprovalsPage() {
  const viewer = await getRegistryViewer();
  if (!viewer) redirect("/login");
  if (!viewer.settings.enabled) notFound();
  // Switched off: only people with approvals still waiting (or their own requisitions) keep the page.
  const [waiting, mine] = await Promise.all([listApprovalsFor(viewer), listMyRequisitions(viewer)]);
  if (!capabilityOn(viewer.settings, "requisitions") && waiting.length === 0 && mine.length === 0) notFound();
  const typeId = await getRequisitionTypeId();
  return (
    <PageShell size="lg">
      <PageHeader
        title="Requisitions"
        description="Requisitions waiting for your approval, and the ones you raised."
        actions={typeId ? <Button size="sm" nativeButton={false} render={<Link href={`/registry/new?type=${typeId}`} />}>Raise a requisition</Button> : null}
      />
      <div className="space-y-6">
        <CalmCard title={`Waiting for you (${waiting.length})`}>
          {waiting.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is waiting for your approval.</p>
          ) : (
            <ul className="divide-y rounded-lg border" data-testid="approvals-waiting">
              {waiting.map((row) => (
                <li key={row.recordId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <Link href={`/registry/approvals/${row.recordId}`} className="font-mono font-medium text-primary hover:underline">
                    {row.reference}
                  </Link>
                  <span className="min-w-0 flex-1 truncate">{row.subject}</span>
                  <span className="text-muted-foreground">{row.requesterName}</span>
                  <span className="tabular-nums">{row.total}</span>
                  <Badge variant="secondary">{row.stepLabel}</Badge>
                  {row.waitingSince ? <span className="text-xs text-muted-foreground">since {formatDisplayDateTime(row.waitingSince)}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </CalmCard>
        <CalmCard title="Raised by you">
          {mine.length === 0 ? (
            <p className="text-sm text-muted-foreground">You have not raised any requisitions.</p>
          ) : (
            <ul className="divide-y rounded-lg border" data-testid="approvals-mine">
              {mine.map((row) => (
                <li key={row.recordId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <Link href={`/registry/approvals/${row.recordId}`} className="font-mono font-medium text-primary hover:underline">
                    {row.reference}
                  </Link>
                  <span className="min-w-0 flex-1 truncate">{row.subject}</span>
                  <span className="tabular-nums">{row.total}</span>
                  <Badge variant="outline">{REQUISITION_STATUS_LABELS[row.status]}</Badge>
                  <span className="text-xs text-muted-foreground">{formatDisplayDate(row.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CalmCard>
      </div>
    </PageShell>
  );
}
