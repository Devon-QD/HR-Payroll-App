import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { RecordDraftQueue } from "@/src/modules/admin/components/record-draft-queue";
import { getRecordDrafts } from "@/src/modules/admin/data/get-record-drafts";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "New people to review",
};

export const dynamic = "force-dynamic";

export default async function PeopleDraftsPage({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.EMPLOYEE.submit)) notFound();
  const [organizationId, params] = await Promise.all([getSessionOrganizationId(), searchParams]);
  if (!organizationId) notFound();
  const drafts = await getRecordDrafts(organizationId, "EMPLOYEE", capabilities.userId);
  return (
    <PageShell>
      <PeoplePageHeader
        title="New people to review"
        description="New employees and payees entered by HR. Someone other than the person who entered one approves it, which creates the record."
      />
      <RecordDraftQueue
        kind="EMPLOYEE"
        {...drafts}
        canApprove={capabilities.can(DRAFT_PERMISSIONS.EMPLOYEE.approve)}
        viewerUserId={capabilities.userId}
        justSubmitted={params.submitted === "1"}
      />
    </PageShell>
  );
}
