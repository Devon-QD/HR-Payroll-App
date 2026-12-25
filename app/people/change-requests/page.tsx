import type { Metadata } from "next";

import { DecisionQueue } from "@/src/core/dashboard/decision-queue";
import { formatDisplayDate } from "@/src/lib/format";
import { PageShell } from "@/src/components/layout/page-shell";
import { ChangeRequestQueue } from "@/src/modules/hr/components/change-request-queue";
import { PersonalChangeList } from "@/src/modules/hr/components/personal-change-list";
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
  // Your own record is decided by someone else, so it is listed but not offered.
  const mayDecide = (row: (typeof queue.pending)[number]) =>
    row.requestedByUserId !== capabilities.userId && row.employee.id !== capabilities.employeeId;
  return (
    <DecisionQueue
      actions={queue.pending.filter(mayDecide).map((row) => ({
        id: `change-${row.id}`,
        title: `${row.employee.name}'s details`,
        reason: `${row.lines.map((line) => line.label).join(", ")} · asked ${formatDisplayDate(row.createdAt.slice(0, 10))}`,
        href: "/people/change-requests",
        urgency: "medium" as const,
        category: "changes" as const,
        actionLabel: "Decide",
        employeeId: row.employee.id,
        personName: row.employee.name,
      }))}
    >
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
          waitingList={
            <PersonalChangeList rows={queue.pending} viewerUserId={capabilities.userId} viewerEmployeeId={capabilities.employeeId ?? null} />
          }
        />
      </PageShell>
    </DecisionQueue>
  );
}
