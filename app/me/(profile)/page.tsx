import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getTeamCards } from "@/src/core/dashboard/get-team-cards";
import { ApprovalsAuthorityCard, TeamAvailabilityCard } from "@/src/core/dashboard/team-cards";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { EmployeeProfile } from "@/src/modules/hr/components/employee-profile";
import { MyDetailsChanges } from "@/src/modules/hr/components/my-details-changes";
import { RecordComments } from "@/src/modules/admin/components/record-comments";
import { getRecordComments } from "@/src/modules/admin/data/get-record-comments";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { MeOverviewAttention } from "@/src/modules/hr/components/me-overview-attention";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { countPendingCorrespondenceAcknowledgements } from "@/src/modules/hr/data/get-employee-correspondence";
import { getMyChangeRequests } from "@/src/modules/hr/data/get-employee-change-requests";
import { countExpiringEmployeeFileItems } from "@/src/modules/hr/data/get-employee-file-extras";
import { getSelfServiceProfileExtras } from "@/src/modules/hr/data/get-self-service-profile-extras";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { buildMeOverviewAttentionItems } from "@/src/modules/hr/lib/me-overview-attention-items";

export const metadata: Metadata = {
  title: "My Profile",
};

export const dynamic = "force-dynamic";

/**
 * My Profile Overview (round 4, "every fact once"):
 * 1. Needs attention (letters to acknowledge, expiring items, forfeiture)
 * 2. For a manager without a Home: approvals and team availability
 * 3. Missing details line, Employment, Personal, Emergency contact,
 *    Identity & statutory
 * Leave balances, manager and contact are in the quick facts rail; pay is
 * on Contracts / Payslips; the timeline is on History; "Need help?" and
 * announcements are on the dashboard.
 */
export default async function MyProfilePage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    return (
      <HubEmptyState message="No employee record is linked to your account." />
    );
  }

  const employeeId = capabilities.employeeId;

  const [employee, extras, pendingCorrespondenceCount, expiringFileCount, myChanges, teamCards] =
    await Promise.all([
      getEmployeeProfile(employeeId),
      getSelfServiceProfileExtras(employeeId),
      countPendingCorrespondenceAcknowledgements(employeeId),
      countExpiringEmployeeFileItems(employeeId),
      getMyChangeRequests(employeeId),
      // Managers with only the Employee role have no Home; their cards are here.
      capabilities.isEmployeeOnly ? getTeamCards() : Promise.resolve(null),
    ]);

  if (!employee) {
    notFound();
  }

  const organizationId = await getSessionOrganizationId();
  const comments = organizationId
    ? await getRecordComments(organizationId, "EMPLOYEE", employeeId, {
        userId: capabilities.userId,
        employeeId,
        // Own record: the shared thread only, whatever else the viewer holds.
        can: () => false,
      })
    : null;

  // Balance and payslip rows are left out: the balance is in the rail and
  // pay is on Payslips, so neither is repeated here.
  const attentionItems = buildMeOverviewAttentionItems({
    pendingCorrespondenceCount,
    expiringFileCount,
    vacationForfeitureWarning: extras.vacationForfeitureWarning,
  });

  return (
    <>
      <MeOverviewAttention items={attentionItems} />
      {teamCards ? (
        <div className="nx-home-team">
          <div className="nx-home-team-grid">
            <ApprovalsAuthorityCard data={teamCards} />
            <TeamAvailabilityCard data={teamCards} />
          </div>
        </div>
      ) : null}
      <EmployeeProfile
        employee={employee}
        isSelfService
        payTabsLabel="Contracts and Payslips"
        hasHistoryTab={employee.workforceCategory !== "BOARD"}
      />
      {myChanges ? <MyDetailsChanges data={myChanges} /> : null}
      {comments ? <RecordComments data={comments} title="Notes with HR" selfService /> : null}
    </>
  );
}
