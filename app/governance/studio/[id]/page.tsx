import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { WorkflowStudio } from "@/src/modules/governance/components/workflow-studio";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { loadStudio } from "@/src/modules/governance/data/studio";

export const metadata: Metadata = { title: "Workflow Studio" };
export const dynamic = "force-dynamic";

export default async function StudioDesignerPage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireGovernanceView(), params]);
  const data = await loadStudio(viewer.organizationId, id, viewer);
  if (!data) notFound();
  return (
    <>
      <BreadcrumbRecordName href={`/governance/studio/${id}`} name={data.template.name} />
      <GovernanceFrame area="studio" title="Workflow Studio" description={data.template.description ?? "Design the route a request takes, test it, then publish it."}>
        <WorkflowStudio key={`${id}:${data.submitted?.id ?? ""}`} data={data} canEdit={viewer.canManage || viewer.canPublish} canPublish={viewer.canPublish} />
      </GovernanceFrame>
    </>
  );
}
