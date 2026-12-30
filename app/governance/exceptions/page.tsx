import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { ExceptionQueue } from "@/src/modules/governance/components/exception-queue";
import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { getGovernanceViewer } from "@/src/modules/governance/data/access";
import { assignablePeople, listExceptions, mayWorkExceptions } from "@/src/modules/governance/data/exceptions";

export const metadata: Metadata = { title: "Requests on hold" };
export const dynamic = "force-dynamic";

/** Whoever manages a kind of request may open this without the governance permission. */
export default async function ExceptionsPage() {
  const [viewer, capabilities] = await Promise.all([getGovernanceViewer(), requireAuthenticatedCapabilities()]);
  const { permissions } = capabilities;
  if (!mayWorkExceptions(permissions)) {
    if (!viewer.canView) notFound();
    return (
      <GovernanceFrame area="exceptions" title="Requests on hold" description="Requests nobody can sign, or that need a look.">
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Only people who manage a kind of request, such as leave or appraisals, can see its exceptions.</p>
      </GovernanceFrame>
    );
  }
  const [rows, people] = await Promise.all([
    listExceptions({ userId: viewer.userId, organizationId: viewer.organizationId, employeeId: viewer.employeeId, permissions }),
    assignablePeople(viewer.organizationId),
  ]);
  return (
    <GovernanceFrame area="exceptions" limited={!viewer.canView} title="Requests on hold" description="Requests nobody can sign, or that need a look. Nothing here is approved until an officer signs.">
      <ExceptionQueue rows={rows} people={people} />
    </GovernanceFrame>
  );
}
