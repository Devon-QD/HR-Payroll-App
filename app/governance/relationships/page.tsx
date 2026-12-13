import type { Metadata } from "next";

import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { RelationshipMatrix } from "@/src/modules/governance/components/relationship-matrix";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { listRules } from "@/src/modules/governance/data/authority-view";
import { loadWorkspace } from "@/src/modules/governance/data/workspace";

export const metadata: Metadata = { title: "Relationships" };
export const dynamic = "force-dynamic";

export default async function RelationshipsPage({ searchParams }: { searchParams: Promise<{ employee?: string }> }) {
  const [viewer, params] = await Promise.all([requireGovernanceView(), searchParams]);
  const [workspace, rules] = await Promise.all([loadWorkspace(viewer.organizationId), listRules(viewer.organizationId, "RELATIONSHIP")]);
  return (
    <GovernanceFrame area="relationships" title="Relationships" description="Who each person answers to, for every kind of reporting and request.">
      <RelationshipMatrix workspace={workspace} rules={rules} canEdit={viewer.canManage} employee={params.employee ?? null} />
    </GovernanceFrame>
  );
}
