import type { Metadata } from "next";

import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { StudioList } from "@/src/modules/governance/components/studio-list";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { listTemplates } from "@/src/modules/governance/data/studio";

export const metadata: Metadata = { title: "Workflow Studio" };
export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const viewer = await requireGovernanceView();
  return (
    <GovernanceFrame area="studio" title="Workflow Studio" description="Design the route a request takes, test it, then publish it.">
      <StudioList templates={await listTemplates(viewer.organizationId)} canEdit={viewer.canManage || viewer.canPublish} />
    </GovernanceFrame>
  );
}
