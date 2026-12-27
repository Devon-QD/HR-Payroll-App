import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { WorkflowStudio } from "@/src/modules/governance/components/workflow-studio";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { loadStudio } from "@/src/modules/governance/data/studio";

export const metadata: Metadata = { title: "Workflow Studio" };
export const dynamic = "force-dynamic";

export default async function StudioDesignerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ request?: string | string[] }> }) {
  const [viewer, { id }, { request }] = await Promise.all([requireGovernanceView(), params, searchParams]);
  const asked = typeof request === "string" ? request : undefined;
  const data = await loadStudio(viewer.organizationId, id, viewer);
  if (!data) notFound();
  return (
    <>
      <BreadcrumbRecordName href={`/governance/studio/${id}`} name={data.template.name} />
      <GovernanceFrame area="studio" title="Workflow Studio" description={data.template.description ?? "Design the route a request takes, test it, then publish it."}>
        <WorkflowStudio key={`${id}:${data.submitted?.id ?? ""}:${asked ?? ""}`} data={data} request={asked} canEdit={viewer.canManage || viewer.canPublish} canPublish={viewer.canPublish} />
      </GovernanceFrame>
    </>
  );
}
