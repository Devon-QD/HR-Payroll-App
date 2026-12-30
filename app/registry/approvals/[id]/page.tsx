import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { RequisitionPanel } from "@/src/modules/registry/components/requisition-panel";
import { RequisitionRoute } from "@/src/modules/registry/components/requisition-route";
import { getOrderContext } from "@/src/modules/inventory/data/get-order-context";
import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { toRequisitionView } from "@/src/modules/registry/data/requisition-view";
import { getRequisition } from "@/src/modules/registry/services/registry-requisitions";

export const metadata: Metadata = { title: "Requisition" };
export const dynamic = "force-dynamic";

/**
 * One requisition for its requester and its approvers. Approvers need no
 * Registry role: being on the route is enough to see it and decide.
 */
export default async function RequisitionApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([getRegistryViewer(), params]);
  if (!viewer) redirect("/login");
  if (!viewer.settings.enabled) notFound();
  const workspace = hasWorkspaceAccess(viewer);
  const detail = await getRequisition(viewer, id, workspace ? viewer : null);
  if (!detail) notFound();
  const orderContext = await getOrderContext(detail);
  return (
    <PageShell size="lg">
      <PageHeader
        title={detail.subject}
        code={detail.reference}
        section="Requisition"
        icon={ClipboardCheck}
        description={detail.description ?? undefined}
        actions={
          workspace ? (
            <Link href={`/registry/${detail.recordId}`} className="text-sm text-primary hover:underline">
              Open the full reference
            </Link>
          ) : null
        }
      />
      <CalmCard title="Requisition">
        <RequisitionPanel view={toRequisitionView(detail)} {...orderContext} />
      </CalmCard>
      <RequisitionRoute detail={detail} />
    </PageShell>
  );
}
