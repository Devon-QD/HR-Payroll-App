import type { Metadata } from "next";

import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { StructureWorkspace } from "@/src/modules/governance/components/structure-workspace";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { loadWorkspace } from "@/src/modules/governance/data/workspace";

export const metadata: Metadata = { title: "Structure" };
export const dynamic = "force-dynamic";

export default async function StructurePage() {
  const viewer = await requireGovernanceView();
  return (
    <GovernanceFrame area="structure" title="Structure" description="Departments, positions and job classifications.">
      <StructureWorkspace workspace={await loadWorkspace(viewer.organizationId)} canEdit={viewer.canManagePeople} />
    </GovernanceFrame>
  );
}
