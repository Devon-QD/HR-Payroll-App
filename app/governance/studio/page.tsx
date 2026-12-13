import type { Metadata } from "next";

import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { StudioList } from "@/src/modules/governance/components/studio-list";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { listTemplates } from "@/src/modules/governance/data/studio";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";

export const metadata: Metadata = { title: "Workflow Studio" };
export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const viewer = await requireGovernanceView();
  const [templates, inUse] = await Promise.all([listTemplates(viewer.organizationId), isGovernanceLive(viewer.organizationId)]);
  return (
    <GovernanceFrame area="studio" title="Workflow Studio" description="Design the route a request takes, test it, then publish it.">
      <StudioList templates={templates} inUse={inUse} canEdit={viewer.canManage || viewer.canPublish} canPublish={viewer.canPublish} />
    </GovernanceFrame>
  );
}
