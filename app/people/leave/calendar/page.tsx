import type { Metadata } from "next";
import Link from "next/link";

import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { LeaveCalendarBoard } from "@/src/modules/hr/components/leave-calendar-board";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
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

  const rangeLabel = `${formatDisplayDate(board.from)} – ${formatDisplayDate(board.to)}`;

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
      <PeoplePageHeader
        title="Who’s Out"
        description={`Team leave calendar for ${rangeLabel}. People on leave now pulse; click anyone for a summary. Medical details are never shown.`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {board.access.canFilterAll ? (
              <Link
                href="/people/leave"
                className="text-sm font-medium underline-offset-2 hover:underline"
              >
                Open leave queue
              </Link>
            ) : (
              <Link
                href="/me/leave"
                className="text-sm font-medium underline-offset-2 hover:underline"
              >
                My leave
              </Link>
            )}
          </div>
        }
      />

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
        today={board.today}
        holidays={board.holidays}
        teams={board.teams}
      />
    </PageShell>
  );
}
