import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { APPROVAL_POLICIES_VIEW } from "@/src/config/settings-nav.config";
import { PolicyEditor } from "@/src/modules/approvals/components/policy-editor";
import { getPolicyEditor } from "@/src/modules/approvals/data/get-policy-editor";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Approval route" };
export const dynamic = "force-dynamic";

/** Settings → Approval routes → one process: edit, check, test, activate or schedule, history. */
export default async function PolicyRoutePage({ params }: { params: Promise<{ process: string }> }) {
  const [{ process }, capabilities] = await Promise.all([params, requireAuthenticatedCapabilities()]);
  const key = process.replace("-", ":");
  const data = await getPolicyEditor(key, capabilities);
  if (!data || !(capabilities.canAny(...APPROVAL_POLICIES_VIEW) || data.mayView)) return <NotFoundState />;
  return (
    <BreadcrumbLabelOverridesProvider labels={{ [`/settings/approvals/${process}`]: data.process.name }}>
      <PageShell size="lg">
        <PageHeader
          title={`${data.process.name} approval route`}
          description={
            data.canEdit
              ? "Change the route, check it, test it with a real person, then activate it now or on a date. Every version is kept."
              : "The route in use and its history. You can test it with a person; changing it needs the right access."
          }
        />
        {data.decidedInStudio ? (
          <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">
            New leave follows the published workflow in{" "}
            <Link href="/governance/studio" className="font-medium underline underline-offset-2">
              Workflow Studio
            </Link>
            . Change it there: this route only applies to requests that started on it.
          </p>
        ) : null}
        <PolicyEditor data={data} />
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
