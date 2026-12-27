import Link from "next/link";

import { CalendarOff } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { DataTable } from "@/src/components/app/collection";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { leaveStatusBadgeVariant } from "@/src/config/ui-colors";
import { CalmCard } from "@/src/components/record/detail";
import type { TeamAwayRow } from "@/src/modules/hr/lib/team-away";
import type { ManagerTeamSpaceData } from "@/src/modules/hr/data/get-manager-team-space";
import { formatDisplayDate } from "@/src/lib/format";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/** Rows of coming leave before the rest are left to the calendar. */
const MAX_SOON = 5;
const dates = (row: TeamAwayRow) =>
  row.startDate === row.endDate ? formatDisplayDate(row.startDate) : `${formatDisplayDate(row.startDate)} to ${formatDisplayDate(row.endDate)}`;

/** Who is away today, and who will be: names and dates, never the kind of leave. */
function TeamAwayCard({ away, calendar }: { away: ManagerTeamSpaceData["away"]; calendar: boolean }) {
  const more = away.soon.length - MAX_SOON;
  return (
    <CalmCard icon={CalendarOff} title="Who is away" action={calendar ? { label: "Leave calendar", href: "/people/leave/calendar" } : undefined} data-testid="team-away">
      <div className="grid gap-5 text-sm sm:grid-cols-2">
        <div>
          <h3 className="font-medium text-muted-foreground">Today</h3>
          {away.today.length === 0 ? (
            <p className="mt-1.5">Everyone is in.</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {away.today.map((row) => (
                <li key={row.employeeId}>
                  <span className="font-medium">{row.name}</span>
                  <span className="text-muted-foreground"> · until {formatDisplayDate(row.endDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="font-medium text-muted-foreground">Next 30 days</h3>
          {away.soon.length === 0 ? (
            <p className="mt-1.5">Nobody has leave booked.</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {away.soon.slice(0, MAX_SOON).map((row) => (
                <li key={`${row.employeeId}-${row.startDate}`}>
                  <span className="font-medium">{row.name}</span>
                  <span className="text-muted-foreground"> · {dates(row)}</span>
                </li>
              ))}
              {more > 0 ? <li className="text-muted-foreground">and {more} more</li> : null}
            </ul>
          )}
        </div>
      </div>
    </CalmCard>
  );
}

type ManagerTeamSpaceProps = {
  data: ManagerTeamSpaceData;
  /** Header overflow for secondary destinations (rendered by the page). */
  overflowItems?: OverflowMenuItem[];
};

/**
 * Manager team home body — roster, pending leave, probation attention.
 * Header chrome stays with MeProfileChrome / PeoplePageHeader.
 */
export function ManagerTeamSpace({
  data,
  overflowItems = [],
}: ManagerTeamSpaceProps) {
  const { reports, pendingLeave, attention, away, canApproveLeave, probationWarningDays } = data;
  const awayUntil = new Map(away.today.map((row) => [row.employeeId, row.endDate]));

  const probationAttention = reports.filter((report) => {
    if (
      report.probationPhase !== "active" &&
      report.probationPhase !== "upcoming"
    ) {
      return false;
    }
    return (
      report.daysUntilProbationEnd != null &&
      report.daysUntilProbationEnd <= probationWarningDays
    );
  });

  return (
    <div className="space-y-8">
      {overflowItems.length > 0 ? (
        <div className="flex justify-end">
          <OverflowMenu label="Team actions" items={overflowItems} />
        </div>
      ) : null}

      {attention.pendingLeaveCount > 0 ||
      attention.probationAttentionCount > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {attention.pendingLeaveCount > 0 ? (
            <span>
              <Link
                href="#pending-leave"
                className="font-medium underline-offset-4 hover:underline"
              >
                {attention.pendingLeaveCount} leave approval
                {attention.pendingLeaveCount === 1 ? "" : "s"}
              </Link>{" "}
              waiting on you
            </span>
          ) : null}
          {attention.probationAttentionCount > 0 ? (
            <span>
              <Link
                href="#probation"
                className="font-medium underline-offset-4 hover:underline"
              >
                {attention.probationAttentionCount} probation
                {attention.probationAttentionCount === 1 ? "" : "s"}
              </Link>{" "}
              ending within {probationWarningDays} days
            </span>
          ) : null}
        </HubAttentionStrip>
      ) : null}

      <TeamAwayCard away={away} calendar={canApproveLeave} />

      {probationAttention.length > 0 ? (
        <section id="probation" aria-labelledby="team-probation-heading">
          <div className="mb-4 flex items-center gap-2">
            <SectionHeading id="team-probation-heading">
              Probation attention
            </SectionHeading>
            <Badge variant="outline">{probationAttention.length}</Badge>
          </div>
          <div className="divide-y divide-border/70">
            {probationAttention.map((report) => (
              <article
                key={`probation-${report.employeeId}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  {report.profileHref ? (
                    <Link
                      href={report.profileHref}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {report.displayName}
                    </Link>
                  ) : (
                    <p className="font-medium">{report.displayName}</p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[
                      report.employeeNumber,
                      report.positionTitle,
                      report.probationLabel,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {report.probationEndDate ? (
                  <span className="text-sm text-muted-foreground">
                    Ends {formatDisplayDate(report.probationEndDate)}
                  </span>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {canApproveLeave ? (
        <section id="pending-leave" aria-labelledby="team-leave-heading">
          <div className="mb-4 flex items-center gap-2">
            <SectionHeading id="team-leave-heading">
              Pending leave approvals
            </SectionHeading>
            <Badge variant="outline">{pendingLeave.length}</Badge>
          </div>
          {pendingLeave.length === 0 ? (
            <HubEmptyState message="No leave approvals waiting on you for your team." />
          ) : (
            <div className="divide-y divide-border/70">
              {pendingLeave.map((request) => (
                <Link
                  key={request.id}
                  href={request.detailHref}
                  className="flex flex-col gap-1 border-l-[3px] py-3 pl-3 hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between"
                  style={{ borderLeftColor: request.leaveTypeColour }}
                >
                  <div>
                    <p className="font-medium">
                      {request.employeeName}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        {request.leaveTypeName}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {request.employeeNumber}
                      {request.requestNumber
                        ? ` · ${request.requestNumber}`
                        : ""}{" "}
                      · {formatDisplayDate(request.startDate)} –{" "}
                      {formatDisplayDate(request.endDate)}
                    </p>
                  </div>
                  <Badge variant={leaveStatusBadgeVariant(request.status)}>
                    {label(request.status)}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <section aria-labelledby="team-roster-heading">
        <div className="mb-4 flex items-center gap-2">
          <SectionHeading id="team-roster-heading">
            Direct reports
          </SectionHeading>
          <Badge variant="outline">{reports.length}</Badge>
        </div>
        <DataTable
          caption="Direct reports"
          rows={reports}
          getRowId={(report) => report.employeeId}
          rowHref={(report) => report.profileHref ?? report.documentsHref}
          rowLabel={(report) => `Open ${report.displayName}`}
          url={{ basePath: "/me/team", params: {} }}
          empty={<HubEmptyState message="No direct reports found." />}
          rowActions={(report) => [
            ...(report.profileHref
              ? [{ key: "profile", label: "Open profile", href: report.profileHref }]
              : []),
            {
              key: "documents",
              label: "Team documents",
              href: report.documentsHref,
            },
            ...(canApproveLeave
              ? [
                  {
                    key: "request-leave",
                    label: "Request leave for them",
                    href: `/people/leave/new?employeeId=${report.employeeId}`,
                  },
                ]
              : []),
            ...(canApproveLeave && report.pendingLeaveCount > 0
              ? [{ key: "leave", label: "Leave queue", href: "/people/leave" }]
              : []),
          ]}
          columns={[
            {
              id: "name",
              header: "Name",
              cell: (report) => (
                <>
                  <span className="font-medium">{report.displayName}</span>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[
                      report.employeeNumber,
                      report.positionTitle,
                      report.departmentName,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </>
              ),
            },
            {
              id: "emergency",
              header: "Emergency contacts",
              cell: (report) =>
                report.emergencyContacts.length > 0 ? (
                  <ol className="space-y-1.5">
                    {report.emergencyContacts.map((contact, index) => (
                      <li key={index} className="text-sm" data-testid="team-emergency-contact">
                        <span>{contact.name}</span>
                        {contact.relationship ? (
                          <span className="text-muted-foreground"> · {contact.relationship}</span>
                        ) : null}
                        {contact.phone ? (
                          <a
                            href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`}
                            className="block text-xs text-primary hover:underline"
                          >
                            {contact.phone}
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="text-xs text-muted-foreground">Not on file</span>
                ),
            },
            {
              id: "status",
              header: "Status",
              card: "badges",
              cell: (report) => (
                <div className="flex flex-wrap items-center gap-2">
                  {awayUntil.has(report.employeeId) ? (
                    <Badge variant="info">Away until {formatDisplayDate(awayUntil.get(report.employeeId)!)}</Badge>
                  ) : (
                    <Badge variant="outline">{label(report.employmentStatus)}</Badge>
                  )}
                  {report.probationLabel &&
                  (report.probationPhase === "active" ||
                    report.probationPhase === "upcoming") ? (
                    <Badge variant="warning">{report.probationLabel}</Badge>
                  ) : null}
                </div>
              ),
            },
            {
              id: "activity",
              header: "Open items",
              card: "badges",
              cell: (report) => (
                <div className="flex flex-wrap items-center gap-2">
                  {report.pendingLeaveCount > 0 ? (
                    <Badge variant="warning">
                      {report.pendingLeaveCount} leave
                    </Badge>
                  ) : null}
                  {report.managerVisibleLetterCount > 0 ? (
                    <Badge variant="secondary">
                      {report.managerVisibleLetterCount} letter
                      {report.managerVisibleLetterCount === 1 ? "" : "s"}
                    </Badge>
                  ) : null}
                  {report.pendingLeaveCount === 0 &&
                  report.managerVisibleLetterCount === 0 ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
