import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { APPROVAL_POLICIES_VIEW } from "@/src/config/settings-nav.config";
import { ApprovalPoliciesWorkspace } from "@/src/modules/approvals/components/approval-policies-workspace";
import { getApprovalPolicies } from "@/src/modules/approvals/data/get-approval-policies";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Approval policies" };
export const dynamic = "force-dynamic";

/**
 * Settings → Workflows & Approvals → Approval policies. Phase 1: every
 * approval and sign-off route in one place, read-only, with health checks.
 */
export default async function ApprovalPoliciesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny(...APPROVAL_POLICIES_VIEW)) {
    return <NotFoundState description="Approval policies need administration or people management access." />;
  }
  const page = await getApprovalPolicies();
  if (!page) return <NotFoundState />;
  return (
    <PageShell size="lg">
      <PageHeader
        title="Approval policies"
        description="Who prepares, approves, verifies, signs and acknowledges each process in the app, and where a route has a gap or a risk."
      />
      <ApprovalPoliciesWorkspace policies={page.policies} findings={page.findings} summary={page.summary} />
    </PageShell>
  );
}
