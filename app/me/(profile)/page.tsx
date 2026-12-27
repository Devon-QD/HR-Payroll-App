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
import { MyLeavingCard } from "@/src/modules/hr/components/my-leaving-card";
import { MySetUpCard } from "@/src/modules/hr/components/my-set-up-card";
import { listDutyTodos } from "@/src/modules/hr/data/get-duty-sign-offs";
import { getMyLifecycleTasks } from "@/src/modules/hr/data/get-my-lifecycle-tasks";
import { getMyLeaving } from "@/src/modules/hr/data/get-my-leaving";
import { getMySetUp } from "@/src/modules/hr/data/get-my-set-up";
import { asksSomething } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { localDateLabel, localGreeting } from "@/src/core/dashboard/greeting";
import { GettingStartedCard } from "@/src/modules/hr/components/getting-started-card";
import { getCelebrations } from "@/src/modules/appearance/data/get-celebrations";
import { MyMomentsCard } from "@/src/modules/hr/components/kind-notes";
import { getMyMoments } from "@/src/modules/hr/data/get-kind-notes";
import { MyTodayCard } from "@/src/modules/hr/components/my-today-card";
import { getGettingStarted, getMyTodayFacts, myTodayRows } from "@/src/modules/hr/data/get-my-today";
import { needsYouLine } from "@/src/modules/hr/lib/my-today";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { countPendingCorrespondenceAcknowledgements } from "@/src/modules/hr/data/get-employee-correspondence";
import { getMyChangeRequests } from "@/src/modules/hr/data/get-employee-change-requests";
import { countExpiringEmployeeFileItems } from "@/src/modules/hr/data/get-employee-file-extras";
import { getCachedProfileExtras } from "@/src/modules/hr/data/get-employee-record-summary";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { buildMeOverviewAttentionItems } from "@/src/modules/hr/lib/me-overview-attention-items";

export const metadata: Metadata = {
  title: "My Profile",
};

export const dynamic = "force-dynamic";

/**
 * My Profile Overview (round 4, "every fact once"):
 * 1. Getting started for someone new, then Today: what needs them, their next
 *    leave, newest payslip and holiday, and the four things people come for.
 *    While joining, what is still needed from them follows
 * 2. For a manager without a Home: approvals and team availability
 * 3. Missing details line, Employment, Personal, Emergency contact,
 *    Identity & statutory
 * Leave balances, manager and contact are in the quick facts rail; pay is
 * on Contracts / Payslips; the timeline is on History; "Need help?" and
 * announcements are on the dashboard.
 */
export default async function MyProfilePage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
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
  const { start } = await searchParams;
  const mayAskForLeave = capabilities.can("leave.request");

  const [employee, extras, pendingCorrespondenceCount, expiringFileCount, myChanges, teamCards, lifecycleTasks, setUp, leaving, duty, comments, todayFacts, welcome, celebrations, moments] =
    await Promise.all([
      getEmployeeProfile(employeeId),
      getCachedProfileExtras(employeeId),
      countPendingCorrespondenceAcknowledgements(employeeId),
      countExpiringEmployeeFileItems(employeeId),
      getMyChangeRequests(employeeId),
      // Managers with only the Employee role have no Home; their cards are here.
      capabilities.isEmployeeOnly ? getTeamCards() : Promise.resolve(null),
      getMyLifecycleTasks(),
      getMySetUp(employeeId),
      getMyLeaving(employeeId),
      getSessionOrganizationId().then((id) => (id ? listDutyTodos(id, capabilities) : [])),
      getSessionOrganizationId().then((id) =>
        id
          ? getRecordComments(id, "EMPLOYEE", employeeId, {
              userId: capabilities.userId,
              employeeId,
              // Own record: the shared thread only, whatever else the viewer holds.
              can: () => false,
            })
          : null,
      ),
      getSessionOrganizationId().then((id) => (id ? getMyTodayFacts(employeeId, id) : null)),
      getGettingStarted({ userId: capabilities.userId, employeeId, canAskForLeave: mayAskForLeave, asked: start === "1" }),
      getSessionOrganizationId().then((id) => (id ? getCelebrations(id, capabilities.userId) : null)),
      getMyMoments(capabilities.userId, employeeId),
    ]);

  if (!employee) {
    notFound();
  }

  // Balance and payslip rows are left out: the balance is in the rail and
  // pay is on Payslips, so neither is repeated here.
  const attentionItems = buildMeOverviewAttentionItems({
    pendingCorrespondenceCount,
    expiringFileCount,
    lifecycleTasks: lifecycleTasks.filter(
      // Their own part is on the set-up card while that shows.
      (task) => asksSomething(task.state) && !(setUp && task.employeeName === null),
    ),
    dutyForms: duty.filter((d) => d.own && d.tab === "todo"),
    vacationForfeitureWarning: extras.vacationForfeitureWarning,
  });

  const canAskForLeave = mayAskForLeave && employee.workforceCategory !== "BOARD";
  const rows = todayFacts ? myTodayRows(todayFacts, attentionItems) : [];
  const firstName = employee.preferredName?.trim() || employee.firstName;

  return (
    <>
      {welcome ? <GettingStartedCard data={welcome} firstName={firstName} /> : null}
      <MyTodayCard
        // People with a Home are greeted there.
        title={capabilities.isEmployeeOnly && !welcome ? `${localGreeting()}, ${firstName}` : "Today"}
        line={`${localDateLabel()} · ${needsYouLine(rows, setUp ? setUp.items.filter((item) => !item.done).length : 0)}`}
        rows={rows}
        canAskForLeave={canAskForLeave}
        canThank={Boolean(celebrations?.allowed) && employee.workforceCategory !== "BOARD"}
      />
      {/* Leaving stays plain: nothing is marked while someone is on their way out. */}
      {celebrations?.on && moments && !leaving ? <MyMomentsCard data={moments} /> : null}
      {setUp ? <MySetUpCard data={setUp} /> : null}
      {leaving ? <MyLeavingCard data={leaving} /> : null}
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
