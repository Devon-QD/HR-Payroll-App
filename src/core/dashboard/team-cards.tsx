import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, CircleCheck, ClipboardCheck, ShieldAlert, ShieldCheck, Users } from "lucide-react";

import type { TeamCardsData, TeamPerson } from "@/src/core/dashboard/get-team-cards";
import type { AwayPerson } from "@/src/core/dashboard/team-cards-model";

import "./team-cards.css";

/** Rows shown before the rest are left to the linked page. */
const MAX_ROWS = 3;

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-TT", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${iso}T12:00:00Z`),
  );
}

function dates(person: AwayPerson): string {
  return person.startDate === person.endDate
    ? shortDate(person.startDate)
    : `${shortDate(person.startDate)} – ${shortDate(person.endDate)}`;
}

function CardHead({ id, icon, title, link }: { id: string; icon: ReactNode; title: string; link: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
      <h2 id={id} className="inline-flex items-center gap-2 text-base font-semibold text-heading">
        {icon}
        {title}
      </h2>
      {link}
    </div>
  );
}

const HEAD_LINK = "shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline";

function Row({
  href,
  tone,
  icon,
  title,
  detail,
}: {
  href: string | null;
  tone: "default" | "warning";
  icon: ReactNode;
  title: string;
  detail: string;
}) {
  const body = (
    <>
      <span className="nx-team-row-icon" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-heading">{title}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      {href ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="nx-team-row" data-tone={tone}>
          {body}
        </Link>
      ) : (
        <div className="nx-team-row" data-tone={tone}>
          {body}
        </div>
      )}
    </li>
  );
}

/** Home card for managers: what waits for their decision, and approvals left without cover. */
export function ApprovalsAuthorityCard({ data }: { data: TeamCardsData }) {
  const { approvals, gaps, links, viewerEmployeeId } = data;
  const tiles = [
    { label: "Awaiting action", value: approvals.waiting, tone: "default" },
    { label: "Delegated to me", value: approvals.delegated, tone: "info" },
    { label: "Cover needed", value: gaps.length, tone: gaps.length > 0 ? "warning" : "default" },
  ];
  const rows = [
    ...gaps.map((gap) => {
      const own = gap.employeeId === viewerEmployeeId;
      return {
        key: `gap:${gap.employeeId}:${gap.startDate}`,
        href: links.cover ?? links.calendar,
        tone: "warning" as const,
        icon: <ShieldAlert className="size-4" />,
        title: own ? "You are away with no one covering your approvals" : `No one is covering ${gap.name}’s approvals`,
        detail: `Away ${dates(gap)} · ${gap.people} ${gap.people === 1 ? "person" : "people"} without a backup approver`,
      };
    }),
    ...approvals.groups.map((group) => ({
      key: group.type,
      href: group.href,
      tone: "default" as const,
      icon: <ClipboardCheck className="size-4" />,
      title: `${group.label} awaiting you`,
      detail: group.overdue > 0 ? `${group.overdue} overdue` : "Waiting for your decision",
    })),
  ];

  return (
    <section className="nx-team-card bg-card" aria-labelledby="dashboard-approvals" data-testid="dashboard-approvals">
      <CardHead
        id="dashboard-approvals"
        icon={<ShieldCheck className="size-4 text-primary" aria-hidden />}
        title="Approvals & authority"
        link={
          <Link href="/notifications" className={HEAD_LINK}>
            Open to-do list
          </Link>
        }
      />
      <div className="nx-team-body nx-team-approvals">
        <dl className="nx-team-tiles">
          {tiles.map((tile) => (
            <div key={tile.label} className="nx-team-tile" data-tone={tile.tone}>
              <dt>{tile.label}</dt>
              <dd>{tile.value}</dd>
            </div>
          ))}
        </dl>
        {rows.length > 0 ? (
          <ul className="flex min-w-0 flex-col gap-2">
            {rows.slice(0, MAX_ROWS).map(({ key, ...row }) => (
              <Row key={key} {...row} />
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
            Nothing is waiting for you, and no cover is missing in the next 30 days.
          </p>
        )}
      </div>
    </section>
  );
}

function statusText(person: TeamPerson): string {
  if (person.status === "leave") return `On leave until ${shortDate(person.date!)}`;
  if (person.status === "other") return "Other absence";
  if (person.status === "starts") return `Starts ${shortDate(person.date!)}`;
  return "Available";
}

/** People under their manager, one step in for each level. */
function PeopleList({ people }: { people: readonly TeamPerson[] }) {
  return (
    <ul>
      {people.map((person) => (
        <li key={person.employeeId}>
          <div className="nx-team-person" data-testid="team-person" data-status={person.status}>
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium text-heading">{person.name}</span>
              {person.positionTitle ? (
                <span className="text-xs text-muted-foreground"> {person.positionTitle}</span>
              ) : null}
            </span>
            <span className="nx-team-status">
              <span data-part={person.status} aria-hidden />
              {statusText(person)}
            </span>
          </div>
          {person.children.length > 0 ? <PeopleList people={person.children} /> : null}
        </li>
      ))}
    </ul>
  );
}

const countPeople = (people: readonly TeamPerson[]): number =>
  people.reduce((sum, person) => sum + 1 + countPeople(person.children), 0);

const RADIUS = 42;
const AROUND = 2 * Math.PI * RADIUS;

/** Home card for managers: everyone below them, at every level, and who is in today. */
export function TeamAvailabilityCard({ data }: { data: TeamCardsData }) {
  const { availability: team, links } = data;
  const parts = [
    { key: "available", label: "Available", value: team.available },
    { key: "leave", label: "On leave", value: team.onLeave },
    { key: "other", label: "Other absence", value: team.otherAbsence },
  ];
  const percent = (value: number) => (team.total === 0 ? 0 : Math.round((value / team.total) * 100));
  const before = (index: number) => parts.slice(0, index).reduce((sum, part) => sum + part.value, 0);
  const more = team.people.length - MAX_ROWS;

  return (
    <section className="nx-team-card bg-card" aria-labelledby="dashboard-team" data-testid="dashboard-team">
      <CardHead
        id="dashboard-team"
        icon={<Users className="size-4 text-primary" aria-hidden />}
        title="Team availability"
        link={
          links.team ? (
            <Link href={links.team} className={HEAD_LINK}>
              My team
            </Link>
          ) : null
        }
      />
      <div className="nx-team-body nx-team-availability">
        <div className="nx-team-ring">
          {/* The list beside it says the same in words. */}
          <svg viewBox="0 0 100 100" aria-hidden>
            <circle cx="50" cy="50" r={RADIUS} className="nx-team-ring-track" />
            {parts.map((part, index) =>
              part.value > 0 ? (
                <circle
                  key={part.key}
                  cx="50"
                  cy="50"
                  r={RADIUS}
                  data-part={part.key}
                  strokeDasharray={`${(part.value / team.total) * AROUND} ${AROUND}`}
                  strokeDashoffset={-(before(index) / team.total) * AROUND}
                />
              ) : null,
            )}
          </svg>
          <p>
            <strong>{team.total}</strong>
            <span>{team.total === 1 ? "person" : "people"}</span>
          </p>
        </div>
        <dl className="nx-team-legend">
          {parts.map((part) => (
            <div key={part.key}>
              <dt>
                <span data-part={part.key} aria-hidden />
                {part.label}
              </dt>
              <dd>
                <strong>{part.value}</strong> <span>({percent(part.value)}%)</span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="nx-team-people">
          <h3 id="dashboard-team-people">Everyone below you ({countPeople(data.team)})</h3>
          {/* Scrolls inside the card, so it takes focus for the arrow keys. */}
          <div className="nx-team-scroll" role="region" aria-labelledby="dashboard-team-people" tabIndex={0}>
            <PeopleList people={data.team} />
          </div>
        </div>
        <div className="nx-team-away">
          <h3>{team.peopleAre === "out" ? "Out today" : "Next away"}</h3>
          {team.people.length > 0 ? (
            <ul>
              {team.people.slice(0, MAX_ROWS).map((person) => (
                <li key={person.employeeId}>
                  <span className="min-w-0 truncate font-medium text-heading">{person.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {team.peopleAre === "out"
                      ? person.endDate === data.today
                        ? "Last day today"
                        : `Until ${shortDate(person.endDate)}`
                      : dates(person)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No leave booked in the next 30 days.</p>
          )}
          {links.calendar ? (
            <Link href={links.calendar} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
              {more > 0 ? `${more} more on the calendar` : "Open calendar"}
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}
