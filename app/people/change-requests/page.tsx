import type { Metadata } from "next";

import { PageShell } from "@/src/components/layout/page-shell";
import { ChangeRequestQueue } from "@/src/modules/hr/components/change-request-queue";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getChangeRequestQueue } from "@/src/modules/hr/data/get-employee-change-requests";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "Change requests",
};

export const dynamic = "force-dynamic";

/** HR: employees' requests to change their personal details. */
export default async function PeopleChangeRequestsPage() {
  const capabilities = await requirePeopleManageAccess();
  const organizationId = await getSessionOrganizationId();
  const queue = organizationId ? await getChangeRequestQueue(organizationId, "PERSONAL") : { pending: [], decided: [] };
  return (
    <PageShell>
      <PeoplePageHeader
        title="Change requests"
        description="Employees asking to change their name, date of birth, address, sign-in email or ID numbers. Approving updates their record."
      />
      <ChangeRequestQueue
        kind="PERSONAL"
        pending={queue.pending}
        decided={queue.decided}
        viewerUserId={capabilities.userId}
        viewerEmployeeId={capabilities.employeeId ?? null}
        now={new Date().toISOString()}
      />
    </PageShell>
  );
}
