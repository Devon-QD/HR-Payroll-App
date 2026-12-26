import { getSickCaseAlerts } from "@/src/modules/hr/data/get-sick-case-alerts";
import { todayIsoDate } from "@/src/lib/today";
import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  buildCalendarEvents,
  type CalendarEvent,
  type CalendarEventKind,
} from "@/src/modules/hr/lib/calendar-events";
import { getExpiringDocuments } from "@/src/modules/hr/data/get-expiring-documents";
import { expiringListHref, expiryTitle, whoSeesDocument } from "@/src/modules/hr/lib/document-expiry";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { isoDay } from "@/src/modules/hr/lib/leave-calendar-grid";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  preferredName: true,
} as const;

const contractSelect = {
  id: true,
  employeeId: true,
  jobTitle: true,
  endDate: true,
  probationEndDate: true,
  employee: {
    select: {
      ...personSelect,
      position: { select: { title: true } },
      assignments: {
        where: { isCurrent: true },
        take: 1,
        select: { position: { select: { title: true } } },
      },
    },
  },
} as const;

const OPEN_TASK_STATUSES = ["PENDING", "IN_PROGRESS", "BLOCKED"] as const;

function personName(person: {
  firstName: string;
  lastName: string;
  preferredName: string | null;
}): string {
  return `${person.preferredName?.trim() || person.firstName} ${person.lastName}`.trim();
}

/**
 * The dashboard's dates for the calendar window. Each kind loads only for
 * viewers who may see it on the dashboard (the same permission checks), and
 * `kinds` lists those, so the page offers only the switches that apply.
 */
export async function getCalendarEvents(input: {
  organizationId: string;
  capabilities: UserCapabilities;
  from: string;
  to: string;
  /** Limit people to one department. */
  departmentId: string | null;
  /** Limit people to these (the viewer's team). */
  employeeIds: string[] | null;
}): Promise<{ events: CalendarEvent[]; kinds: CalendarEventKind[] }> {
  const { organizationId, capabilities, from, to } = input;
  const canViewPeople = capabilities.canAny("people.directory.view", "people.manage");
  // Birthdays and anniversaries are personal dates: the directory alone is not enough.
  const canViewOccasions = canViewPeople && capabilities.canAny("people.occasions.view", "people.manage");
  const canViewContracts = capabilities.canAny("contracts.view", "contracts.manage", "people.manage");
  const canViewPayroll = capabilities.canAny("payroll.view", "payroll.manage", "payroll.setup");
  const canViewSickCases = capabilities.can("leave.medical.view");
  const canViewDocuments = capabilities.can("people.manage");

  const inRange = {
    gte: new Date(`${from}T00:00:00.000Z`),
    lte: new Date(`${to}T23:59:59.999Z`),
  };
  const scopeWhere = {
    organizationId,
    ...(input.departmentId ? { departmentId: input.departmentId } : {}),
    ...(input.employeeIds ? { id: { in: input.employeeIds } } : {}),
  };
  const openTasks = {
    assigneeUserId: capabilities.userId,
    status: { in: [...OPEN_TASK_STATUSES] },
    dueAt: inRange,
  };
  const taskSelect = {
    id: true,
    label: true,
    dueAt: true,
    case: { select: { employee: { select: personSelect } } },
  } as const;

  const [people, probations, contracts, onboarding, offboarding, payRun, documents] = await Promise.all([
    canViewPeople
      ? prisma.employee.findMany({
          where: { ...scopeWhere, ...staffOnlyEmployeeWhere() },
          select: {
            ...personSelect,
            hireDate: true,
            terminationDate: true,
            dateOfBirth: true,
            isArchived: true,
            employmentStatus: true,
          },
        })
      : Promise.resolve([]),
    canViewContracts
      ? prisma.employmentContract.findMany({
          where: {
            isCurrent: true,
            status: "ACTIVE",
            ...probationUndecidedWhere,
            probationEndDate: inRange,
            employee: { ...scopeWhere, ...staffOnlyEmployeeWhere() },
          },
          select: contractSelect,
        })
      : Promise.resolve([]),
    canViewContracts
      ? prisma.employmentContract.findMany({
          where: {
            isCurrent: true,
            endDate: inRange,
            employee: { ...scopeWhere, ...staffOnlyEmployeeWhere() },
          },
          select: contractSelect,
        })
      : Promise.resolve([]),
    prisma.employeeOnboardingTask.findMany({
      where: {
        ...openTasks,
        case: {
          organizationId,
          status: { in: ["OPEN", "READY"] },
          employee: { ...scopeWhere, ...staffOnlyEmployeeWhere() },
        },
      },
      select: taskSelect,
    }),
    prisma.employeeOffboardingTask.findMany({
      where: {
        ...openTasks,
        case: {
          organizationId,
          status: { in: ["OPEN", "CLEARED"] },
          employee: { ...scopeWhere, ...staffOnlyEmployeeWhere() },
        },
      },
      select: taskSelect,
    }),
    canViewPayroll
      ? prisma.payRun.findFirst({
          where: { organizationId, runKind: "REGULAR" },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            payrollPeriod: { select: { name: true, periodEnd: true } },
          },
        })
      : Promise.resolve(null),
    canViewDocuments
      ? getExpiringDocuments({
          organizationId,
          from,
          until: to,
          employeeWhere: {
            ...(input.departmentId ? { departmentId: input.departmentId } : {}),
            ...(input.employeeIds ? { id: { in: input.employeeIds } } : {}),
          },
        })
      : Promise.resolve([]),
  ]);

  // Sick case reminders are about the organisation's open cases, not one team.
  const sickAlerts = canViewSickCases && !input.departmentId && !input.employeeIds ? await getSickCaseAlerts(organizationId, todayIsoDate()).catch(() => []) : [];

  const working = people.filter(
    (person) =>
      !person.isArchived &&
      (person.employmentStatus === "ACTIVE" || person.employmentStatus === "ON_LEAVE"),
  );
  const contractRow = (contract: (typeof contracts)[number], date: Date) => ({
    id: contract.id,
    employeeId: contract.employeeId,
    name: personName(contract.employee),
    date: isoDay(date),
    positionTitle:
      resolveEmployeePositionTitle({
        assignmentPositionTitle: contract.employee.assignments[0]?.position?.title,
        positionTitle: contract.employee.position?.title,
        contractJobTitle: contract.jobTitle,
      }) ?? "",
  });
  const taskRow = (task: (typeof onboarding)[number], stage: string) =>
    task.dueAt
      ? [
          {
            id: task.id,
            employeeId: task.case.employee.id,
            name: personName(task.case.employee),
            date: isoDay(task.dueAt),
            label: task.label,
            stage,
          },
        ]
      : [];
  const payRunOpen = payRun && !["POSTED", "RECONCILED", "CLOSED"].includes(payRun.status);

  const events = buildCalendarEvents({
    from,
    to,
    birthdays: (canViewOccasions ? working : []).flatMap((person) =>
      person.dateOfBirth
        ? [{ id: person.id, name: personName(person), date: isoDay(person.dateOfBirth) }]
        : [],
    ),
    anniversaries: (canViewOccasions ? working : []).map((person) => ({
      id: person.id,
      name: personName(person),
      date: isoDay(person.hireDate),
    })),
    starters: people.map((person) => ({
      id: person.id,
      name: personName(person),
      date: isoDay(person.hireDate),
    })),
    leavers: people.flatMap((person) =>
      person.terminationDate
        ? [{ id: person.id, name: personName(person), date: isoDay(person.terminationDate) }]
        : [],
    ),
    probations: probations.flatMap((row) =>
      row.probationEndDate ? [contractRow(row, row.probationEndDate)] : [],
    ),
    contracts: contracts.flatMap((row) => (row.endDate ? [contractRow(row, row.endDate)] : [])),
    tasks: [
      ...onboarding.flatMap((task) => taskRow(task, "Onboarding")),
      ...offboarding.flatMap((task) => taskRow(task, "Offboarding")),
    ],
    documents: documents.map((document) => ({
      id: document.id,
      name: document.employeeName,
      date: document.expiryDate,
      title: expiryTitle(document),
      detail: whoSeesDocument(document),
      href: expiringListHref(document.kind, document.id),
    })),
    payPeriod:
      payRun && payRunOpen && payRun.payrollPeriod.periodEnd
        ? {
            id: payRun.id,
            name: payRun.payrollPeriod.name,
            date: isoDay(payRun.payrollPeriod.periodEnd),
          }
        : null,
    sickCases: sickAlerts.map((alert) => ({
      id: alert.id,
      caseId: alert.caseId,
      name: alert.employeeName,
      // Overdue shows on today, so it is not lost in the past.
      date: alert.dueOn < todayIsoDate() ? todayIsoDate() : alert.dueOn,
      title: alert.title,
      detail: alert.reason,
    })),
  });

  const kinds: CalendarEventKind[] = [
    ...(canViewOccasions ? (["birthday", "anniversary"] as const) : []),
    ...(canViewContracts ? (["probation", "contract"] as const) : []),
    ...(canViewDocuments ? (["document"] as const) : []),
    ...(canViewPeople ? (["starter", "leaver"] as const) : []),
    ...(canViewPeople || events.some((event) => event.kind === "task") ? (["task"] as const) : []),
    ...(canViewPayroll ? (["payroll"] as const) : []),
    ...(canViewSickCases ? (["sick-case"] as const) : []),
  ];
  return { events, kinds };
}
