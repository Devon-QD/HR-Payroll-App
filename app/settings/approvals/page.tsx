import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { APPROVAL_POLICIES_VIEW } from "@/src/config/settings-nav.config";
import { ApprovalPoliciesWorkspace } from "@/src/modules/approvals/components/approval-policies-workspace";
import { ApprovalsExplained } from "@/src/modules/approvals/components/approvals-explained";
import { approvalAreas } from "@/src/modules/approvals/lib/approval-areas";
import { getApprovalPolicies } from "@/src/modules/approvals/data/get-approval-policies";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Approval routes" };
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
  const areas = approvalAreas(capabilities.canAny);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Approval routes"
        description="Who prepares, approves, verifies, signs and acknowledges each process in the app, and where a route has a gap or a risk."
      />
      <ApprovalsExplained areas={areas} leaveInStudio={page.policies.some((policy) => policy.decidedInStudio)} />
      {areas.length < 2 && page.policies.some((policy) => policy.decidedInStudio) ? (
        <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">
          New leave follows the published workflows in{" "}
          <Link href="/governance/studio" className="font-medium underline underline-offset-2">
            Workflow Studio
          </Link>
          . Everything else follows the routes below.
        </p>
      ) : null}
      <div id="approval-routes" className="scroll-mt-28">
        <ApprovalPoliciesWorkspace policies={page.policies} findings={page.findings} summary={page.summary} />
      </div>
    </PageShell>
  );
}
