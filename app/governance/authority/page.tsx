import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { AuthorityWorkspace } from "@/src/modules/governance/components/authority-workspace";
import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { getGovernanceViewer } from "@/src/modules/governance/data/access";
import { loadAuthorityView } from "@/src/modules/governance/data/authority-view";

export const metadata: Metadata = { title: "Authority" };
export const dynamic = "force-dynamic";

/** Officers asked to arrange cover, or covering, may open this without the governance permission. */
export default async function AuthorityPage({ searchParams }: { searchParams: Promise<{ cover?: string; tab?: string }> }) {
  const [viewer, params] = await Promise.all([getGovernanceViewer(), searchParams]);
  const view = await loadAuthorityView(viewer);
  if (!viewer.canView && view.needs.length === 0 && view.covers.length === 0) notFound();
  return (
    <GovernanceFrame area="authority" limited={!viewer.canView} actions={viewer.canView ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href="/settings/approvals?tab=away" />}>When someone is away</Button> : null} title="Signing authority" description="Who may sign, for whom, and who signs while they are away.">
      <AuthorityWorkspace view={view} canManage={viewer.canManageAuthority} canArrange={viewer.canManageAuthority} full={viewer.canView} openNeed={params.cover ?? null} openTab={params.tab === "authorities" || params.tab === "groups" ? params.tab : "cover"} />
    </GovernanceFrame>
  );
}
