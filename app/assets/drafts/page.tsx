import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { RecordDraftQueue } from "@/src/modules/admin/components/record-draft-queue";
import { getRecordDrafts } from "@/src/modules/admin/data/get-record-drafts";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "New assets to review",
};

export const dynamic = "force-dynamic";

export default async function AssetDraftsPage({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const [enabled, capabilities, organizationId, params] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
    searchParams,
  ]);
  if (!enabled) notFound();
  if (!capabilities) redirect("/login");
  if (!organizationId || !capabilities.canAny(...DRAFT_PERMISSIONS.ASSET.submit)) notFound();
  const drafts = await getRecordDrafts(organizationId, "ASSET", capabilities.userId);
  return (
    <PageShell>
      <PageHeader
        title="New assets to review"
        description="Assets entered for the register. Someone other than the person who entered one approves it, which adds it to the register."
      />
      <RecordDraftQueue
        kind="ASSET"
        {...drafts}
        canApprove={capabilities.can(DRAFT_PERMISSIONS.ASSET.approve)}
        viewerUserId={capabilities.userId}
        justSubmitted={params.submitted === "1"}
      />
    </PageShell>
  );
}
