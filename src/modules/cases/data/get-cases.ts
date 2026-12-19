import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  canAppeal,
  canChangeCasePerson,
  canDeleteCase,
  canEditCaseDetails,
  canEditCaseEntry,
  caseRole,
  CASES_PERMISSION,
  isLiveWarning,
  type AppealResult,
  type CaseEntryKind,
  type CaseOutcome,
  type CaseStage,
  type CaseType,
} from "@/src/modules/cases/lib/case-rules";
import { usersHolding } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export function canManageCases(capabilities: Pick<UserCapabilities, "permissions">): boolean {
  return capabilities.permissions.includes(CASES_PERMISSION);
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

type PersonName = { firstName: string; lastName: string; preferredName: string | null };
function nameOf(person: PersonName | null | undefined): string {
  return person ? `${person.preferredName || person.firstName} ${person.lastName}` : "";
}

/** HR officers who may handle cases (holders of cases.manage), with their employee ids. */
export async function loadCaseHandlers(organizationId: string): Promise<{ id: string; name: string; employeeId: string | null }[]> {
  const holders = await usersHolding(organizationId, [CASES_PERMISSION]);
  if (!holders.length) return [];
  const rows = await prisma.user.findMany({
    where: { organizationId, id: { in: holders.map((h) => h.id) } },
    select: { id: true, employeeId: true },
  });
  const employeeOf = new Map(rows.map((r) => [r.id, r.employeeId]));
  return holders.map((h) => ({ id: h.id, name: h.name, employeeId: employeeOf.get(h.id) ?? null }));
}

export type CaseRow = {
  id: string;
  caseNumber: string;
  type: CaseType;
  stage: CaseStage;
  category: string;
  severity: string | null;
  summary: string;
  employeeId: string;
  employeeName: string;
  respondentName: string | null;
  handlerName: string | null;
  outcome: CaseOutcome | null;
  liveWarning: boolean;
  warningExpiresOn: string | null;
  hearingAt: string | null;
  openedAt: string;
  updatedAt: string;
};

const caseSelect = {
  id: true,
  caseNumber: true,
  type: true,
  stage: true,
  category: true,
  severity: true,
  summary: true,
  employeeId: true,
  respondentEmployeeId: true,
  handlerUserId: true,
  outcome: true,
  warningExpiresOn: true,
  appealResult: true,
  hearingAt: true,
  employeeNotifiedAt: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: { firstName: true, lastName: true, preferredName: true } },
  respondent: { select: { firstName: true, lastName: true, preferredName: true } },
} as const;

type CaseRecord = {
  id: string;
  caseNumber: string;
  type: string;
  stage: string;
  category: string;
  severity: string | null;
  summary: string;
  employeeId: string;
  respondentEmployeeId: string | null;
  handlerUserId: string | null;
  outcome: string | null;
  warningExpiresOn: Date | null;
  appealResult: string | null;
  hearingAt: Date | null;
  employeeNotifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  employee: PersonName;
  respondent: PersonName | null;
};

function toRow(item: CaseRecord, handlers: Map<string, string>, today: string): CaseRow {
  return {
    id: item.id,
    caseNumber: item.caseNumber,
    type: item.type as CaseType,
    stage: item.stage as CaseStage,
    category: item.category,
    severity: item.severity,
    summary: item.summary,
    employeeId: item.employeeId,
    employeeName: nameOf(item.employee),
    respondentName: item.respondent ? nameOf(item.respondent) : null,
    handlerName: item.handlerUserId ? (handlers.get(item.handlerUserId) ?? null) : null,
    outcome: item.outcome as CaseOutcome | null,
    liveWarning: isLiveWarning(
      {
        outcome: item.outcome as CaseOutcome | null,
        warningExpiresOn: day(item.warningExpiresOn),
        appealResult: item.appealResult as AppealResult | null,
        stage: item.stage as CaseStage,
      },
      today,
    ),
    warningExpiresOn: day(item.warningExpiresOn),
    hearingAt: iso(item.hearingAt),
    openedAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

export type StaffOption = { id: string; name: string; department: string | null };

export type CasesPage = {
  today: string;
  canManage: boolean;
  isStaff: boolean;
  /** HR: every case the viewer is not a party to. */
  cases: CaseRow[];
  /** The viewer's own cases (as they see them). */
  mine: CaseRow[];
  staff: StaffOption[];
  handlers: { id: string; name: string }[];
  viewerEmployeeId: string | null;
};

export async function getCasesPage(capabilities: UserCapabilities): Promise<CasesPage | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const today = todayIsoDate();
  const canManage = canManageCases(capabilities);
  const viewerEmployeeId = capabilities.employeeId;
  const me = viewerEmployeeId
    ? await prisma.employee.findFirst({ where: { id: viewerEmployeeId, organizationId, ...staffOnlyEmployeeWhere() }, select: { id: true } })
    : null;

  const [all, mine, staff, handlers] = await Promise.all([
    canManage
      ? prisma.employeeCase.findMany({
          where: {
            organizationId,
            deletedAt: null,
            // Never a case the viewer is part of (respondent may be null, so
            // spell it out: NOT on a null column would drop the row).
            ...(me
              ? {
                  employeeId: { not: me.id },
                  OR: [{ respondentEmployeeId: null }, { respondentEmployeeId: { not: me.id } }],
                }
              : {}),
          },
          orderBy: [{ updatedAt: "desc" }],
          take: 300,
          select: caseSelect,
        })
      : Promise.resolve([]),
    me
      ? prisma.employeeCase.findMany({
          where: { organizationId, deletedAt: null, employeeId: me.id, OR: [{ type: "GRIEVANCE" }, { employeeNotifiedAt: { not: null } }] },
          orderBy: { createdAt: "desc" },
          select: caseSelect,
        })
      : Promise.resolve([]),
    prisma.employee.findMany({
      where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, preferredName: true, department: { select: { name: true } } },
    }),
    canManage ? loadCaseHandlers(organizationId) : Promise.resolve([]),
  ]);

  const handlerNames = new Map(handlers.map((h) => [h.id, h.name]));
  return {
    today,
    canManage,
    isStaff: Boolean(me),
    cases: all.map((c) => toRow(c, handlerNames, today)),
    mine: mine.map((c) => toRow(c, handlerNames, today)),
    staff: staff.map((s) => ({ id: s.id, name: nameOf(s), department: s.department?.name ?? null })),
    handlers: handlers.map((h) => ({ id: h.id, name: h.name })),
    viewerEmployeeId: me?.id ?? null,
  };
}

export type CaseEntryRow = {
  id: string;
  kind: CaseEntryKind;
  body: string;
  occurredAt: string;
  sharedWithEmployee: boolean;
  authorName: string | null;
  fileName: string | null;
  /** The viewer may correct this entry's text. */
  canEdit: boolean;
  /** When the text was last corrected (null = never). */
  editedAt: string | null;
};

export type CaseDetail = CaseRow & {
  role: "manager" | "employee";
  details: string;
  incidentDate: string | null;
  handlerUserId: string | null;
  outcomeNote: string | null;
  outcomeAt: string | null;
  appealedAt: string | null;
  appealReason: string | null;
  appealResult: AppealResult | null;
  appealNote: string | null;
  appealDecidedAt: string | null;
  employeeNotifiedAt: string | null;
  closedAt: string | null;
  raisedByName: string | null;
  canAppeal: boolean;
  /** HR handler, or an HR officer who raised this case themselves. */
  canDelete: boolean;
  /** HR may correct the details (the case is open). */
  canEditDetails: boolean;
  /** HR may also change the person the case is about / who raised it. */
  canChangePerson: boolean;
  respondentEmployeeId: string | null;
  /** Staff to choose from when correcting the case (HR, open cases only). */
  staff: StaffOption[];
  entries: CaseEntryRow[];
  handlers: { id: string; name: string }[];
  /** Other live warnings this employee has (HR only). */
  otherLiveWarnings: { id: string; caseNumber: string; outcome: CaseOutcome; warningExpiresOn: string }[];
  today: string;
};

export async function getCaseDetail(id: string, capabilities: UserCapabilities): Promise<CaseDetail | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const item = await prisma.employeeCase.findFirst({
    where: { id, organizationId, deletedAt: null },
    select: {
      ...caseSelect,
      details: true,
      incidentDate: true,
      outcomeNote: true,
      outcomeAt: true,
      appealedAt: true,
      appealReason: true,
      appealNote: true,
      appealDecidedAt: true,
      closedAt: true,
      raisedByUserId: true,
      sourceTicketId: true,
    },
  });
  if (!item) return null;
  const role = caseRole(
    {
      type: item.type as CaseType,
      employeeId: item.employeeId,
      respondentEmployeeId: item.respondentEmployeeId,
      employeeNotifiedAt: iso(item.employeeNotifiedAt),
    },
    { employeeId: capabilities.employeeId, canManage: canManageCases(capabilities) },
  );
  if (!role) return null;
  const today = todayIsoDate();

  const [entries, handlers] = await Promise.all([
    prisma.employeeCaseEntry.findMany({
      where: { caseId: item.id, ...(role === "employee" ? { sharedWithEmployee: true } : {}) },
      orderBy: { occurredAt: "asc" },
      select: { id: true, kind: true, body: true, occurredAt: true, sharedWithEmployee: true, authorUserId: true, fileName: true },
    }),
    role === "manager" ? loadCaseHandlers(organizationId) : Promise.resolve([]),
  ]);
  const canEditDetails = role === "manager" && canEditCaseDetails(item.stage as CaseStage);
  const [edits, staff] = await Promise.all([
    entries.length
      ? prisma.auditEvent.findMany({
          where: { organizationId, entityType: "EmployeeCaseEntry", action: "UPDATE", entityId: { in: entries.map((e) => e.id) } },
          orderBy: { createdAt: "asc" },
          select: { entityId: true, createdAt: true },
        })
      : Promise.resolve([]),
    canEditDetails
      ? prisma.employee.findMany({
          where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
          orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
          select: { id: true, firstName: true, lastName: true, preferredName: true, department: { select: { name: true } } },
        })
      : Promise.resolve([]),
  ]);
  const editedAt = new Map(edits.filter((e) => e.entityId).map((e) => [e.entityId!, e.createdAt.toISOString()]));
  const userIds = [...new Set([...entries.map((e) => e.authorUserId), item.raisedByUserId, item.handlerUserId].filter((v): v is string => Boolean(v)))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { organizationId, id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const userNames = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));

  const others =
    role === "manager"
      ? await prisma.employeeCase.findMany({
          where: { organizationId, deletedAt: null, employeeId: item.employeeId, type: "DISCIPLINARY", id: { not: item.id }, warningExpiresOn: { gt: new Date(`${today}T00:00:00.000Z`) } },
          select: { id: true, caseNumber: true, outcome: true, warningExpiresOn: true, appealResult: true, stage: true },
        })
      : [];

  const row = toRow(item, userNames, today);
  return {
    ...row,
    role,
    details: item.details,
    incidentDate: day(item.incidentDate),
    handlerUserId: item.handlerUserId,
    outcomeNote: item.outcomeNote,
    outcomeAt: iso(item.outcomeAt),
    appealedAt: iso(item.appealedAt),
    appealReason: item.appealReason,
    appealResult: item.appealResult as AppealResult | null,
    appealNote: item.appealNote,
    appealDecidedAt: iso(item.appealDecidedAt),
    employeeNotifiedAt: iso(item.employeeNotifiedAt),
    closedAt: iso(item.closedAt),
    raisedByName: item.raisedByUserId ? (userNames.get(item.raisedByUserId) ?? null) : null,
    canDelete: canDeleteCase(role, { userId: capabilities.userId, canManage: canManageCases(capabilities) }, item.raisedByUserId),
    canAppeal: role === "employee" && canAppeal({ stage: row.stage, outcome: row.outcome, outcomeAt: iso(item.outcomeAt) }, today),
    entries: entries.map((e) => ({
      id: e.id,
      kind: e.kind as CaseEntryKind,
      body: e.body,
      occurredAt: e.occurredAt.toISOString(),
      sharedWithEmployee: e.sharedWithEmployee,
      authorName: e.authorUserId ? (userNames.get(e.authorUserId) ?? null) : null,
      fileName: e.fileName,
      canEdit: canEditCaseEntry({ kind: e.kind as CaseEntryKind, authorUserId: e.authorUserId }, { userId: capabilities.userId, role }, item.stage as CaseStage),
      editedAt: editedAt.get(e.id) ?? null,
    })),
    canEditDetails,
    canChangePerson:
      canEditDetails &&
      canChangeCasePerson({ type: item.type as CaseType, stage: item.stage as CaseStage, employeeNotifiedAt: iso(item.employeeNotifiedAt), sourceTicketId: item.sourceTicketId }),
    respondentEmployeeId: item.respondentEmployeeId,
    staff: staff.map((s) => ({ id: s.id, name: nameOf(s), department: s.department?.name ?? null })),
    handlers: handlers.map((h) => ({ id: h.id, name: h.name })),
    otherLiveWarnings: others
      .filter((o) =>
        isLiveWarning(
          { outcome: o.outcome as CaseOutcome | null, warningExpiresOn: day(o.warningExpiresOn), appealResult: o.appealResult as AppealResult | null, stage: o.stage as CaseStage },
          today,
        ),
      )
      .map((o) => ({ id: o.id, caseNumber: o.caseNumber, outcome: o.outcome as CaseOutcome, warningExpiresOn: day(o.warningExpiresOn)! })),
    today,
  };
}
