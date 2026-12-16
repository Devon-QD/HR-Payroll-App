import { cache } from "react";

import { prisma } from "@/lib/prisma";
import {
  approvalsWaiting,
  coverageGaps,
  flattenPeople,
  peopleBelow,
  teamAvailability,
  type ApprovalsWaiting,
  type CoverageGap,
  type TeamAvailability,
} from "@/src/core/dashboard/team-cards-model";
import { todayIsoDate } from "@/src/lib/today";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getInbox } from "@/src/modules/communication/inbox/data/get-inbox";
import { getReportingRows } from "@/src/modules/hr/data/get-team-documents";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";

/** How far ahead the cards look. */
const LOOK_AHEAD_DAYS = 30;

export type TeamCardsData = {
  viewerEmployeeId: string;
  today: string;
  approvals: ApprovalsWaiting;
  gaps: CoverageGap[];
  availability: TeamAvailability;
  links: { team: string | null; calendar: string | null; cover: string | null };
};

const iso = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Everyone below this person at every level, by the same line as leave
 * approval: a person's own "reports to" first, else their position's.
 */
export const getPeopleBelow = cache(async function getPeopleBelow(employeeId: string) {
  const [rows, positions] = await Promise.all([
    getReportingRows(),
    prisma.position.findMany({ select: { id: true, reportsToPositionId: true } }),
  ]);
  const belowIds = flattenPeople(peopleBelow(
    employeeId,
    rows.map((row) => ({
      id: row.candidate.id,
      managerId: row.managerEmployeeId,
      positionId: row.positionId,
      managerPositionId: row.managerPositionId,
    })),
    new Map(positions.map((position) => [position.id, position.reportsToPositionId])),
  ));
  return { rows, belowIds };
});

/**
 * The manager cards on Home. Null unless someone is below the viewer, whatever
 * the viewer's role. Approvals & authority looks one step down; Team
 * availability covers every level below (owner decisions, 13 Dec 2026).
 * Follows the same line as leave approval: a person's own "reports to" first,
 * else their position's. Names and dates only, never the kind of leave.
 */
export const getTeamCards = cache(async function getTeamCards(): Promise<TeamCardsData | null> {
  const [user, capabilities] = await Promise.all([getCurrentUser(), getUserCapabilities()]);
  if (!user?.employeeId || !capabilities) return null;
  const viewerEmployeeId = user.employeeId;
  const organizationId = user.organizationId;

  const { rows, belowIds } = await getPeopleBelow(viewerEmployeeId);
  const reportsOf = (employeeId: string) =>
    rows
      .filter((row) => row.managerEmployeeId === employeeId && row.candidate.id !== employeeId)
      .map((row) => row.candidate.id);
  if (belowIds.length === 0) return null;

  const today = todayIsoDate();
  const until = addIsoDays(today, LOOK_AHEAD_DAYS);
  const [inbox, employees, leaveRows, users, delegations, backupRows] = await Promise.all([
    getInbox(),
    prisma.employee.findMany({
      where: { organizationId, id: { in: [viewerEmployeeId, ...belowIds] }, ...staffOnlyEmployeeWhere() },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        preferredName: true,
        employmentStatus: true,
        hireDate: true,
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    prisma.leaveRequest.findMany({
      where: {
        organizationId,
        employee: staffOnlyEmployeeWhere(),
        status: { in: ["APPROVED", "RECEIVED"] },
        startDate: { lte: new Date(`${until}T00:00:00.000Z`) },
        endDate: { gte: new Date(`${today}T00:00:00.000Z`) },
      },
      select: { employeeId: true, startDate: true, endDate: true },
    }),
    prisma.user.findMany({
      where: {
        organizationId,
        isActive: true,
        OR: [{ employee: null }, { employee: staffOnlyEmployeeWhere() }],
      },
      select: { id: true, employeeId: true },
    }),
    prisma.workflowDelegation.findMany({
      // A reference marks limited cover (some request types, people or amounts),
      // which must not hide a gap in everything else.
      where: { organizationId, revokedAt: null, reference: null, OR: [{ workflowKey: null }, { workflowKey: "leave" }] },
      select: { fromUserId: true, toUserId: true, startsOn: true, endsOn: true },
    }),
    prisma.workflowBackupApprover.findMany({
      where: { organizationId, revokedAt: null, OR: [{ workflowKey: null }, { workflowKey: "leave" }] },
      orderBy: { createdAt: "desc" },
      select: { subjectEmployeeId: true, backupUserId: true },
    }),
  ]);

  const leave = leaveRows.map((row) => ({
    employeeId: row.employeeId,
    startDate: iso(row.startDate),
    endDate: iso(row.endDate),
  }));
  const people = employees.map((employee) => ({
    id: employee.id,
    name: `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim(),
    markedOnLeave: employee.employmentStatus === "ON_LEAVE",
    started: iso(employee.hireDate) <= today,
  }));
  const members = people.filter((person) => person.id !== viewerEmployeeId && person.started);
  if (members.length === 0) return null;
  const direct = new Set([viewerEmployeeId, ...reportsOf(viewerEmployeeId)]);
  const userIdOf = new Map(users.flatMap((row) => (row.employeeId ? [[row.employeeId, row.id] as const] : [])));
  // One backup per person: the newest wins, as in the engine.
  const backups = new Map<string, string>();
  for (const row of backupRows) {
    if (!backups.has(row.subjectEmployeeId)) backups.set(row.subjectEmployeeId, row.backupUserId);
  }

  return {
    viewerEmployeeId,
    today,
    approvals: approvalsWaiting(inbox.items),
    gaps: coverageGaps({
      today,
      until,
      approvers: people.filter((person) => direct.has(person.id)).flatMap((person) => {
        const userId = userIdOf.get(person.id);
        return userId
          ? [{ employeeId: person.id, userId, name: person.name, reportIds: reportsOf(person.id) }]
          : [];
      }),
      leave,
      employeeIdByUserId: new Map(users.map((row) => [row.id, row.employeeId])),
      delegations: delegations.map((row) => ({
        fromUserId: row.fromUserId,
        toUserId: row.toUserId,
        startsOn: iso(row.startsOn),
        endsOn: row.endsOn ? iso(row.endsOn) : null,
      })),
      backups,
    }),
    availability: teamAvailability({
      today,
      members,
      leave,
    }),
    links: {
      // My team goes by position only, and turns away anyone it finds no one for.
      team:
        capabilities.can("people.profile.view_own") &&
        rows.some((row) => row.supervisorEmployeeId === viewerEmployeeId && row.candidate.id !== viewerEmployeeId)
          ? "/me/team"
          : null,
      calendar: capabilities.canAny(
        "leave.manage",
        "people.manage",
        "leave.approve",
        "people.directory.view",
        "leave.request",
      )
        ? "/people/leave/calendar"
        : null,
      // Where backup approvers are chosen.
      cover: capabilities.can("people.manage") ? "/people/structure?tab=attention" : null,
    },
  };
});
