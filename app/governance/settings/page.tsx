import type { Metadata } from "next";

import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { PolicyForm } from "@/src/modules/governance/components/policy-form";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";

export const metadata: Metadata = { title: "Approval policy" };
export const dynamic = "force-dynamic";

export default async function GovernancePolicyPage() {
  const viewer = await requireGovernanceView();
  const [policy, live] = await Promise.all([getGovernancePolicy(viewer.organizationId), isGovernanceLive(viewer.organizationId)]);
  return (
    <GovernanceFrame area="settings" title="Approval policy" description="What happens when an officer is away, has two stages, or the structure changes.">
      {live ? null : <p className="rounded-card border border-info/40 bg-info-bg p-3 text-sm">New leave still uses the earlier approval route. Nothing here affects live requests until the new process is switched on.</p>}
      <PolicyForm policy={policy} canEdit={viewer.canManage} />
    </GovernanceFrame>
  );
}
