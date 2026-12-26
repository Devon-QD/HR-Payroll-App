import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { getDocumentReminders } from "@/src/modules/hr/data/document-reminders";
import {
  addIsoDays,
  isoDaysUntil,
  type DocumentKind,
  type DocumentReminderSettings,
} from "@/src/modules/hr/lib/document-expiry";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

/** The person's own reminders about one document; the last one is the "was reminded" date. */
export const DOCUMENT_REMINDER_TYPE = "ExpiringDocument";
export const DOCUMENT_MANAGER_REMINDER_TYPE = "ExpiringDocumentManager";

const personSelect = {
  id: true,
  employeeNumber: true,
  firstName: true,
  lastName: true,
  preferredName: true,
  position: { select: { title: true } },
  assignments: {
    where: { isCurrent: true },
    take: 1,
    select: { position: { select: { title: true } } },
  },
  user: { select: { id: true, email: true, firstName: true, lastName: true, isActive: true } },
} satisfies Prisma.EmployeeSelect;

type Person = Prisma.EmployeeGetPayload<{ select: typeof personSelect }>;

export type ExpiringDocument = {
  kind: DocumentKind;
  id: string;
  name: string;
  number: string | null;
  /** yyyy-mm-dd */
  expiryDate: string;
  daysLeft: number;
  createdAt: Date;
  employeeId: string;
  employeeNumber: string;
  /** Full name, and the name to use in a sentence. */
  employeeName: string;
  firstName: string;
  positionTitle: string;
  /** The person's own login, when they have one and may see this document. */
  user: { id: string; email: string; name: string } | null;
  hasLogin: boolean;
  employeeVisible: boolean;
};

const iso = (value: Date) => value.toISOString().slice(0, 10);

function personFields(person: Person, employeeVisible: boolean) {
  const user = person.user?.isActive ? person.user : null;
  const firstName = person.preferredName?.trim() || person.firstName;
  return {
    employeeId: person.id,
    employeeNumber: person.employeeNumber,
    employeeName: `${firstName} ${person.lastName}`,
    firstName,
    positionTitle:
      resolveEmployeePositionTitle({
        assignmentPositionTitle: person.assignments[0]?.position?.title,
        positionTitle: person.position?.title,
      }) ?? "",
    hasLogin: Boolean(user),
    employeeVisible,
    user: user && employeeVisible ? { id: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` } : null,
  };
}

/** Counts as still running: not replaced by a newer one, and not marked "not needed". */
export const documentStillCounts = { renewedById: null, remindersOffAt: null } as const;

/**
 * Documents with a date, soonest first: the one list behind Expiring
 * documents, Home, To do, the calendar and the reminders. Replaced ones and
 * ones marked "not needed" are left out.
 */
export async function getExpiringDocuments(input: {
  organizationId: string;
  /** Last date to include, yyyy-mm-dd. */
  until: string;
  /** First date to include; leave out for everything already past. */
  from?: string;
  /** One person's own, limited to what they can see in their file. */
  ownEmployeeId?: string;
  employeeWhere?: Prisma.EmployeeWhereInput;
}): Promise<ExpiringDocument[]> {
  const today = todayIsoDate();
  const where = {
    organizationId: input.organizationId,
    ...documentStillCounts,
    expiryDate: {
      not: null,
      lte: new Date(`${input.until}T00:00:00.000Z`),
      ...(input.from ? { gte: new Date(`${input.from}T00:00:00.000Z`) } : {}),
    },
    ...(input.ownEmployeeId ? { employeeId: input.ownEmployeeId, employeeVisible: true } : {}),
    employee: {
      ...input.employeeWhere,
      ...staffOnlyEmployeeWhere(),
      isArchived: false,
      employmentStatus: { in: ["ACTIVE" as const, "ON_LEAVE" as const] },
    },
  };
  const shared = { id: true, expiryDate: true, employeeVisible: true, createdAt: true, employee: { select: personSelect } } as const;
  const [credentials, training] = await Promise.all([
    prisma.employeeCredential.findMany({ where, select: { ...shared, name: true, referenceNumber: true } }),
    prisma.employeeTrainingRecord.findMany({ where, select: { ...shared, courseName: true } }),
  ]);
  const row = (
    kind: DocumentKind,
    item: { id: string; expiryDate: Date | null; employeeVisible: boolean; createdAt: Date; employee: Person },
    name: string,
    number: string | null,
  ): ExpiringDocument => {
    const expiryDate = iso(item.expiryDate!);
    return {
      kind,
      id: item.id,
      name,
      number,
      expiryDate,
      daysLeft: isoDaysUntil(expiryDate, today),
      createdAt: item.createdAt,
      ...personFields(item.employee, item.employeeVisible),
    };
  };
  return [
    ...credentials.map((item) => row("credential", item, item.name, item.referenceNumber)),
    ...training.map((item) => row("training", item, item.courseName, null)),
  ].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.employeeName.localeCompare(b.employeeName));
}

/** The day each document's reminder last went out, by document id. */
export async function lastReminderDays(ids: string[], type = DOCUMENT_REMINDER_TYPE): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.notification.groupBy({
    by: ["relatedId"],
    where: { relatedType: type, relatedId: { in: ids } },
    _max: { createdAt: true },
  });
  return new Map(
    rows.flatMap((row) => (row.relatedId && row._max.createdAt ? [[row.relatedId, isoDateInTimeZone(row._max.createdAt)] as const] : [])),
  );
}

export type ExpiringListRow = Omit<ExpiringDocument, "createdAt" | "user"> & {
  /** The day the person was last reminded, or why they are not. */
  reminded: { on: string } | { why: "not-yet" | "no-login" | "hidden" | "off" };
};
export type RenewedRow = {
  kind: DocumentKind;
  id: string;
  name: string;
  employeeId: string;
  employeeName: string;
  positionTitle: string;
  expiryDate: string | null;
  addedOn: string;
  addedBy: string | null;
  href: string | null;
};
export type StoppedRow = {
  kind: DocumentKind;
  id: string;
  name: string;
  employeeName: string;
  positionTitle: string;
  expiryDate: string | null;
  stoppedOn: string;
  stoppedBy: string | null;
};
export type ExpiringDocumentsPage = {
  settings: DocumentReminderSettings;
  rows: ExpiringListRow[];
  renewed: RenewedRow[];
  stopped: StoppedRow[];
};

/** "Later" reaches this far, or as far as the first reminder when that is earlier still. */
const LATER_DAYS = 90;
const RENEWED_DAYS = 30;

/** Everything on People → Employee documents → Expiring. */
export async function getExpiringDocumentsPage(organizationId: string): Promise<ExpiringDocumentsPage> {
  const today = todayIsoDate();
  const settings = await getDocumentReminders(organizationId);
  const employee = { ...staffOnlyEmployeeWhere(), isArchived: false };
  const renewedWhere = {
    organizationId,
    employee,
    renews: { isNot: null },
    createdAt: { gte: new Date(`${addIsoDays(today, -RENEWED_DAYS)}T00:00:00.000Z`) },
  };
  const stoppedWhere = { organizationId, employee, renewedById: null, remindersOffAt: { not: null } };
  const renewedSelect = { id: true, expiryDate: true, createdAt: true, addedByUserId: true, storageKey: true, employee: { select: personSelect } } as const;
  const stoppedSelect = { id: true, expiryDate: true, remindersOffAt: true, remindersOffByUserId: true, employee: { select: personSelect } } as const;
  const [documents, newCredentials, newTraining, offCredentials, offTraining] = await Promise.all([
    getExpiringDocuments({ organizationId, until: addIsoDays(today, Math.max(LATER_DAYS, settings.firstDays)) }),
    prisma.employeeCredential.findMany({ where: renewedWhere, orderBy: { createdAt: "desc" }, take: 50, select: { ...renewedSelect, name: true } }),
    prisma.employeeTrainingRecord.findMany({ where: renewedWhere, orderBy: { createdAt: "desc" }, take: 50, select: { ...renewedSelect, courseName: true } }),
    prisma.employeeCredential.findMany({ where: stoppedWhere, orderBy: { remindersOffAt: "desc" }, take: 200, select: { ...stoppedSelect, name: true } }),
    prisma.employeeTrainingRecord.findMany({ where: stoppedWhere, orderBy: { remindersOffAt: "desc" }, take: 200, select: { ...stoppedSelect, courseName: true } }),
  ]);
  const renewed = [
    ...newCredentials.map((item) => ({ ...item, kind: "credential" as const })),
    ...newTraining.map((item) => ({ ...item, kind: "training" as const, name: item.courseName })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const stopped = [
    ...offCredentials.map((item) => ({ ...item, kind: "credential" as const })),
    ...offTraining.map((item) => ({ ...item, kind: "training" as const, name: item.courseName })),
  ].sort((a, b) => b.remindersOffAt!.getTime() - a.remindersOffAt!.getTime());

  const userIds = [...renewed.map((item) => item.addedByUserId), ...stopped.map((item) => item.remindersOffByUserId)];
  const [reminded, users] = await Promise.all([
    lastReminderDays(documents.map((item) => item.id)),
    prisma.user.findMany({
      where: { id: { in: [...new Set(userIds.filter((id): id is string => id !== null))] } },
      select: { id: true, firstName: true, lastName: true },
    }),
  ]);
  const nameOf = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`]));
  const named = (id: string | null) => (id ? (nameOf.get(id) ?? null) : null);

  return {
    settings,
    rows: documents.map(({ createdAt: _createdAt, user: _user, ...item }) => {
      const on = reminded.get(item.id);
      return {
        ...item,
        reminded: on
          ? { on }
          : { why: !item.employeeVisible ? "hidden" : !item.hasLogin ? "no-login" : !settings.person ? "off" : "not-yet" },
      };
    }),
    renewed: renewed.map((item) => {
      const person = personFields(item.employee, true);
      return {
        kind: item.kind,
        id: item.id,
        name: item.name,
        employeeId: person.employeeId,
        employeeName: person.employeeName,
        positionTitle: person.positionTitle,
        expiryDate: item.expiryDate ? iso(item.expiryDate) : null,
        addedOn: isoDateInTimeZone(item.createdAt),
        addedBy: named(item.addedByUserId),
        href: item.storageKey
          ? `/people/employees/${person.employeeId}/${item.kind === "credential" ? "credentials" : "training"}/${item.id}/attachment`
          : null,
      };
    }),
    stopped: stopped.map((item) => {
      const person = personFields(item.employee, true);
      return {
        kind: item.kind,
        id: item.id,
        name: item.name,
        employeeName: person.employeeName,
        positionTitle: person.positionTitle,
        expiryDate: item.expiryDate ? iso(item.expiryDate) : null,
        stoppedOn: isoDateInTimeZone(item.remindersOffAt!),
        stoppedBy: named(item.remindersOffByUserId),
      };
    }),
  };
}

/** One of the person's own documents, for the page where they add the new copy. */
export async function getOwnDocumentToRenew(employeeId: string, kind: DocumentKind, id: string) {
  const where = { id, employeeId, employeeVisible: true };
  const shared = { id: true, expiryDate: true, renewedById: true } as const;
  const row =
    kind === "credential"
      ? await prisma.employeeCredential.findFirst({ where, select: { ...shared, name: true, referenceNumber: true } })
      : await prisma.employeeTrainingRecord
          .findFirst({ where, select: { ...shared, courseName: true } })
          .then((item) => (item ? { ...item, name: item.courseName, referenceNumber: null } : null));
  if (!row) return null;
  const expiryDate = row.expiryDate ? iso(row.expiryDate) : null;
  return {
    kind,
    id: row.id,
    name: row.name,
    number: row.referenceNumber,
    expiryDate,
    daysLeft: expiryDate ? isoDaysUntil(expiryDate, todayIsoDate()) : null,
    replaced: row.renewedById !== null,
  };
}
