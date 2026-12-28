import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { RecordDraftQueue } from "@/src/modules/admin/components/record-draft-queue";
import { canSubmitAssetDrafts } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getAssetDrafts } from "@/src/modules/assets/data/asset-drafts";

export const metadata: Metadata = {
  title: "New assets to review",
};

export const dynamic = "force-dynamic";

export default async function AssetDraftsPage({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const [enabled, access, params] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess(), searchParams]);
  if (!enabled) notFound();
  if (!access) redirect("/login");
  if (!canSubmitAssetDrafts(access)) notFound();
  const drafts = await getAssetDrafts(access);
  return (
    <PageShell>
      <PageHeader
        title="New assets to review"
        description="Assets entered for the register. Someone other than the person who entered one approves it, which adds it to the register."
      />
      <RecordDraftQueue
        kind="ASSET"
        {...drafts}
        // Each entry says so itself: a register manager approves for their own registers.
        canApprove={false}
        viewerUserId={access.capabilities.userId}
        justSubmitted={params.submitted === "1"}
      />
    </PageShell>
  );
}
