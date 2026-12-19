import type { Metadata } from "next";
import { cookies } from "next/headers";

import { PageShell } from "@/src/components/layout/page-shell";
import { getCalendarArt } from "@/src/modules/appearance/data/get-calendar-art";
import { LeaveCalendarBoard } from "@/src/modules/hr/components/leave-calendar-board";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ReturnsNotConfirmed } from "@/src/modules/hr/components/duty-card";
import { listReturnsNotConfirmed } from "@/src/modules/hr/data/get-duty-sign-offs";
import { getLeaveCalendarBoard } from "@/src/modules/hr/data/get-leave-calendar";
import { getLeavePlanAccess } from "@/src/modules/hr/data/get-leave-plan-access";
import {
  CALENDAR_HIDDEN_COOKIE,
  parseHiddenCalendarKinds,
} from "@/src/modules/hr/lib/calendar-events";
import { PEOPLE_SHELL_SIZE } from "@/src/modules/hr/lib/people-shell";

export const metadata: Metadata = {
  title: "Who’s Out",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  view?: string;
  anchor?: string;
  from?: string;
  to?: string;
  departmentId?: string;
  scope?: string;
  /** "1": open with Plan my leave on (the quick search links here). */
  plan?: string;
}>;

export default async function LeaveCalendarPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  // Prefer grid anchors; keep legacy from/to as anchor fallback.
  const anchor =
    params.anchor ??
    params.from ??
    undefined;

  const board = await getLeaveCalendarBoard({
    view: params.view,
    anchor,
    departmentId: params.departmentId,
    scope: params.scope,
  });

  const viewerUserId = board.access.capabilities.userId;
  const [notConfirmed, planAccess, art] = await Promise.all([
    listReturnsNotConfirmed(await requireSessionOrganizationId(), board.access.capabilities),
    getLeavePlanAccess(board.access.capabilities),
    getCalendarArt(),
  ]);
  const hiddenKinds = parseHiddenCalendarKinds(
    (await cookies()).get(CALENDAR_HIDDEN_COOKIE)?.value,
    viewerUserId,
  );

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
      <ReturnsNotConfirmed forms={notConfirmed} />
      <LeaveCalendarBoard
        view={board.view}
        anchor={board.anchor}
        from={board.from}
        to={board.to}
        scope={board.scope}
        departmentId={board.departmentId}
        departments={board.departments}
        entries={board.entries}
        teamEmpty={board.teamEmpty}
        canFilterAll={board.access.canFilterAll}
        myDepartmentId={board.access.myDepartmentId}
        essDepartmentOnly={board.access.essDepartmentOnly}
        restricted={board.restricted}
        today={board.today}
        holidays={board.holidays}
        teams={board.teams}
        startPlanning={params.plan === "1"}
        events={board.events}
        eventKinds={board.eventKinds}
        hiddenKinds={hiddenKinds}
        viewerUserId={viewerUserId}
        canManageHolidays={board.canManageHolidays}
        holidayRecords={board.holidayRecords}
        planAccess={planAccess}
        viewerEmployeeId={board.access.capabilities.employeeId}
        art={art.show ? art : null}
      />
    </PageShell>
  );
}
