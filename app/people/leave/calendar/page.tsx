import type { Metadata } from "next";

import { PageShell } from "@/src/components/layout/page-shell";
import { LeaveCalendarBoard } from "@/src/modules/hr/components/leave-calendar-board";
import { getLeaveCalendarBoard } from "@/src/modules/hr/data/get-leave-calendar";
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

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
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
        canManageHolidays={board.canManageHolidays}
        holidayRecords={board.holidayRecords}
      />
    </PageShell>
  );
}
