import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { Button } from "@/components/ui/button";
import { APPROVALS_VIEW } from "@/src/config/settings-nav.config";
import { PolicyEditor as OfficeEditor } from "@/src/modules/approvals/components/policy-editor";
import { getPolicyEditor } from "@/src/modules/approvals/data/get-policy-editor";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PolicyEditor } from "@/src/modules/governance/components/policy-editor";
import { earlierAddress, kindFromAddress, policyEditors } from "@/src/modules/governance/lib/policy-access";
import { loadPolicy } from "@/src/modules/governance/services/policies";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Approval policy" };
export const dynamic = "force-dynamic";

/** Settings → Approvals → one policy. Payroll and contracts go to an office, so they keep an editor of their own. */
export default async function PolicyPage({ params }: { params: Promise<{ process: string }> }) {
  const [{ process }, capabilities, organizationId] = await Promise.all([params, requireAuthenticatedCapabilities(), requireSessionOrganizationId()]);
  const kind = kindFromAddress(process);
  // Until leave is switched to the policies, its earlier route is the one in use, so that is the one to change.
  const earlier = kind.startsWith("leave") && !(await isGovernanceLive(organizationId)) ? earlierAddress(kind) : null;
  const page = earlier ? null : await loadPolicy(organizationId, kind);
  if (page) {
    const mayEdit = capabilities.canAny(...policyEditors(kind));
    if (!mayEdit && !capabilities.canAny(...APPROVALS_VIEW)) return <NotFoundState />;
    return (
      <BreadcrumbLabelOverridesProvider labels={{ [`/settings/approvals/${process}`]: page.name }}>
        <PageShell size="xl">
          <PageHeader title={page.name} description="One policy for everyone. Each person's own supervisor is found from the organisation chart." />
          {page.custom ? (
            <div className="space-y-3 rounded-xl border border-border bg-card p-6 text-sm">
              <p>This policy was made in Workflow Studio and does more than a sentence can say, so it is changed there.</p>
              <Button nativeButton={false} render={<Link href={`/governance/studio/${page.workflowId}`} />}>Open it in Workflow Studio</Button>
            </div>
          ) : <PolicyEditor key={page.seen} page={page} canEdit={mayEdit} />}
        </PageShell>
      </BreadcrumbLabelOverridesProvider>
    );
  }

  const data = await getPolicyEditor((earlier ?? process).replace("-", ":"), capabilities);
  if (!data || !(capabilities.canAny(...APPROVALS_VIEW) || data.mayView)) return <NotFoundState />;
  return (
    <BreadcrumbLabelOverridesProvider labels={{ [`/settings/approvals/${process}`]: data.process.name }}>
      <PageShell size="lg">
        <PageHeader
          title={data.process.name}
          description={data.canEdit ? "Change who signs, check it, test it with a real person, then use it now or from a date. Every version is kept." : "Who signs, and its history. Changing it needs the right access."}
        />
        <OfficeEditor data={data} />
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
