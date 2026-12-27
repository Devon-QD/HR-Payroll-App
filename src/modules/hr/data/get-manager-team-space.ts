import { confirmedProbationSelect } from "@/src/modules/hr/lib/probation-decision-where";
import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { governedLeaveIds } from "@/src/modules/governance/data/my-tasks";
import { resolveEmergencyContacts } from "@/src/modules/hr/lib/emergency-contacts";
import { EMERGENCY_CONTACTS_SELECT } from "@/src/modules/hr/services/emergency-contacts";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getDirectReportsForSupervisor } from "@/src/modules/hr/data/get-team-documents";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import {
  resolveProbationStatus,
  type ProbationPhase,
} from "@/src/modules/hr/lib/contract-probation";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { TEAM_AWAY_AHEAD_DAYS, teamAway, type TeamAway } from "@/src/modules/hr/lib/team-away";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";
import { todayIsoDate } from "@/src/lib/today";

export type ManagerTeamReport = {
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  positionTitle: string | null;
  managerVisibleLetterCount: number;
  employmentStatus: string;
  probationEndDate: string | null;
  probationPhase: ProbationPhase;
  probationLabel: string | null;
  daysUntilProbationEnd: number | null;
  pendingLeaveCount: number;
  /** Deep link when the viewer may open the HR profile; else null. */
  profileHref: string | null;
  documentsHref: string;
  /** Direct reports only (field tiers, roadmap §2.2: managers see their emergency contacts). */
  emergencyContact: { name: string; relationship: string | null; phone: string | null } | null;
  /** Every emergency contact, primary first (same as `emergencyContact` for the first). */
  emergencyContacts: { name: string; relationship: string | null; phone: string | null }[];
};

export type ManagerTeamPendingLeave = {
  id: string;
  requestNumber: string | null;
  startDate: string;
  endDate: string;
  status: string;
  leaveTypeName: string;
  leaveTypeCategory: string;
  /** Accent colour — category palette, or type colour for OTHER. */
  leaveTypeColour: string;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  detailHref: string;
};

export type ManagerTeamAttention = {
  pendingLeaveCount: number;
  probationAttentionCount: number;
  sharedLetterCount: number;
};

export type ManagerTeamSpaceData = {
  reports: ManagerTeamReport[];
  pendingLeave: ManagerTeamPendingLeave[];
  attention: ManagerTeamAttention;
  /** Approved leave today and in the next 30 days: names and dates only. */
  away: TeamAway;
  canApproveLeave: boolean;
  canViewDirectory: boolean;
  /** The organisation's probation warning window (Settings → Employment setup). */
  probationWarningDays: number;
};

function formatDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Manager self-service team home — scoped strictly to direct reports
 * resolved via reporting lines. Pending leave uses assigned-to-me steps
 * (leave.approve), never org-wide leave.manage queues.
 */
export const getManagerTeamSpace = cache(
  async (): Promise<ManagerTeamSpaceData | null> => {
    const [user, capabilities] = await Promise.all([
      requireCurrentUser(),
      getUserCapabilities(),
    ]);

    if (!capabilities?.employeeId || !user.employeeId) {
      return null;
    }

    const canApproveLeave =
      capabilities.can("leave.approve") || capabilities.can("leave.manage");
    const canViewDirectory = capabilities.canAny(
      "people.directory.view",
      "people.manage",
    );

    const probationWarningDays = await getProbationWarningDays(user.organizationId);

    const governedLeave = canApproveLeave
      ? await governedLeaveIds(
          { userId: user.id, organizationId: user.organizationId, permissions: capabilities.permissions },
          "mine",
        )
      : [];

    const reports = await getDirectReportsForSupervisor(user.employeeId);
    if (reports.length === 0) {
      return {
        reports: [],
        pendingLeave: [],
        attention: {
          pendingLeaveCount: 0,
          probationAttentionCount: 0,
          sharedLetterCount: 0,
        },
        away: { today: [], soon: [] },
        canApproveLeave,
        canViewDirectory,
        probationWarningDays,
      };
    }

    const reportIds = reports.map((report) => report.employeeId);

    const today = todayIsoDate();
    const [employees, contracts, pendingLeaveRows, awayRows] = await Promise.all([
      prisma.employee.findMany({
        where: { id: { in: reportIds }, ...staffOnlyEmployeeWhere() },
        select: {
          id: true,
          employmentStatus: true,
          emergencyContactName: true,
          emergencyContactRelationship: true,
          emergencyContactPhone: true,
          emergencyContacts: EMERGENCY_CONTACTS_SELECT,
        },
      }),
      prisma.employmentContract.findMany({
        where: {
          employeeId: { in: reportIds },
          ...liveEmploymentContractWhere,
        },
        select: {
          employeeId: true,
          probationEndDate: true,
          probationDecisions: confirmedProbationSelect,
        },
      }),
      canApproveLeave
        ? prisma.leaveRequest.findMany({
            where: {
              employeeId: { in: reportIds },
              OR: [
                {
                  status: { in: ["SUBMITTED", "PENDING_APPROVAL"] },
                  approvalSteps: {
                    some: {
                      status: "PENDING",
                      approverUserId: user.id,
                    },
                  },
                },
                { id: { in: governedLeave } },
              ],
            },
            orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
            take: 40,
            select: {
              id: true,
              requestNumber: true,
              startDate: true,
              endDate: true,
              status: true,
              leaveType: {
                select: { name: true, code: true, category: true, colour: true },
              },
              employee: {
                select: {
                  id: true,
                  employeeNumber: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
          })
        : Promise.resolve([]),
      prisma.leaveRequest.findMany({
        where: {
          employeeId: { in: reportIds },
          // As the Team availability card on Home counts them.
          status: { in: ["APPROVED", "RECEIVED"] },
          startDate: { lte: new Date(`${addIsoDays(today, TEAM_AWAY_AHEAD_DAYS)}T00:00:00.000Z`) },
          endDate: { gte: new Date(`${today}T00:00:00.000Z`) },
        },
        select: { employeeId: true, startDate: true, endDate: true },
      }),
    ]);
    const nameOf = new Map(reports.map((report) => [report.employeeId, report.displayName]));
    const away = teamAway(
      awayRows.map((row) => ({ employeeId: row.employeeId, name: nameOf.get(row.employeeId) ?? "", startDate: formatDate(row.startDate), endDate: formatDate(row.endDate) })),
      today,
    );

    const statusById = new Map(
      employees.map((row) => [row.id, row.employmentStatus]),
    );
    const probationByEmployee = new Map(
      contracts.map((row) => [
        row.employeeId,
        { endDate: row.probationEndDate, confirmed: row.probationDecisions.length > 0 },
      ]),
    );

    const pendingLeaveCountByEmployee = new Map<string, number>();
    for (const row of pendingLeaveRows) {
      pendingLeaveCountByEmployee.set(
        row.employee.id,
        (pendingLeaveCountByEmployee.get(row.employee.id) ?? 0) + 1,
      );
    }

    const emergencyById = new Map(
      employees.map((row) => [
        row.id,
        resolveEmergencyContacts({ ...row, contacts: row.emergencyContacts }).map((contact) => ({
          name: contact.name || "Not named",
          relationship: contact.relationship,
          phone: contact.phone,
        })),
      ]),
    );

    const enrichedReports: ManagerTeamReport[] = reports.map((report) => {
      const current = probationByEmployee.get(report.employeeId);
      const probationEnd = current?.endDate ?? null;
      const probation = resolveProbationStatus(probationEnd, undefined, current?.confirmed, probationWarningDays);
      return {
        ...report,
        employmentStatus: statusById.get(report.employeeId) ?? "ACTIVE",
        probationEndDate: probationEnd ? formatDate(probationEnd) : null,
        probationPhase: probation.phase,
        probationLabel: probation.label,
        daysUntilProbationEnd: probation.daysUntilEnd,
        pendingLeaveCount: pendingLeaveCountByEmployee.get(report.employeeId) ?? 0,
        profileHref: canViewDirectory
          ? `/people/employees/${report.employeeId}`
          : null,
        documentsHref: `/people/employees/${report.employeeId}/documents`,
        emergencyContact: emergencyById.get(report.employeeId)?.[0] ?? null,
        emergencyContacts: emergencyById.get(report.employeeId) ?? [],
      };
    });

    const pendingLeave: ManagerTeamPendingLeave[] = pendingLeaveRows.map(
      (row) => ({
        id: row.id,
        requestNumber: row.requestNumber,
        startDate: formatDate(row.startDate),
        endDate: formatDate(row.endDate),
        status: row.status,
        leaveTypeName: row.leaveType.name,
        leaveTypeCategory: row.leaveType.category,
        leaveTypeColour: resolveLeaveDisplayColour({
          leaveTypeCategory: row.leaveType.category,
          leaveTypeColour: row.leaveType.colour,
          leaveTypeCode: row.leaveType.code,
          leaveTypeName: row.leaveType.name,
        }),
        employeeId: row.employee.id,
        employeeNumber: row.employee.employeeNumber,
        employeeName: `${row.employee.firstName} ${row.employee.lastName}`,
        detailHref: `/people/leave/${row.id}`,
      }),
    );

    const probationAttentionCount = enrichedReports.filter((report) => {
      if (report.probationPhase !== "active" && report.probationPhase !== "upcoming") {
        return false;
      }
      if (report.daysUntilProbationEnd == null) {
        return false;
      }
      return report.daysUntilProbationEnd <= probationWarningDays;
    }).length;

    const sharedLetterCount = enrichedReports.reduce(
      (sum, report) => sum + report.managerVisibleLetterCount,
      0,
    );

    return {
      reports: enrichedReports,
      pendingLeave,
      attention: {
        pendingLeaveCount: pendingLeave.length,
        probationAttentionCount,
        sharedLetterCount,
      },
      away,
      canApproveLeave,
      canViewDirectory,
      probationWarningDays,
    };
  },
);
