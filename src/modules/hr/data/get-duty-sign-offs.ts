import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { userNames } from "@/src/lib/user-names";
import { dutyHrPermissions, dutyViewer } from "@/src/modules/hr/lib/duty-access";
import { DUTY_KINDS, dutyGap, dutyRights, dutyTodo, OPEN_DUTY, parseDutyDetails, type DutyDetails, type DutyGap, type DutyKind, type DutyStatus } from "@/src/modules/hr/lib/duty-sign-off";

const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const at = (day: string) => new Date(`${day}T00:00:00.000Z`);
export type DutyReader = { userId: string; employeeId: string | null; canAny: (...codes: string[]) => boolean };

export type DutyPage = {
  id: string; reference: string; kind: DutyKind; status: DutyStatus; employeeId: string; details: DutyDetails; expectedOn: string; today: string; gap: DutyGap; onPaper: boolean;
  /** The leave request or contract it is about, for those who may open it. */
  subjectHref: string | null;
  employee: { at: string; name: string; day: string; note: string | null } | null;
  supervisor: { at: string; name: string; recordedBy: string | null; day: string; note: string | null } | null;
  notBack: { at: string; by: string | null; note: string | null } | null;
  settled: { at: string; by: string | null; note: string | null } | null;
  cancelled: { at: string; by: string | null; reason: string } | null;
  can: ReturnType<typeof dutyRights>;
};

export async function getDutyPage(organizationId: string, id: string, reader: DutyReader): Promise<DutyPage | null> {
  const row = await prisma.dutySignOff.findFirst({ where: { id, organizationId } });
  if (!row) return null;
  const today = todayIsoDate(), expectedOn = iso(row.expectedOn)!, kind = row.kind as DutyKind, details = parseDutyDetails(row.details);
  const can = dutyRights({ ...row, expectedOn }, dutyViewer(reader, row.kind), today);
  if (!can.view) return null;
  const names = await userNames([row.supervisorSignedByUserId, row.notBackByUserId, row.settledByUserId, row.cancelledByUserId]);
  const day = iso(row.confirmedOn) ?? iso(row.resumedOn);
  return {
    id, reference: row.reference, kind, status: row.status as DutyStatus, employeeId: row.employeeId, details, expectedOn, today, onPaper: row.onPaper, can,
    gap: day ? dutyGap(kind, details, expectedOn, day) : null,
    subjectHref: row.leaveRequestId ? `/people/leave/${row.leaveRequestId}` : can.own || can.hr ? `/people/employees/${row.employeeId}/contracts/${row.contractId}` : null,
    employee: row.employeeSignedAt ? { at: row.employeeSignedAt.toISOString(), name: row.employeeSignedName ?? details.name, day: iso(row.resumedOn)!, note: row.employeeNote } : null,
    supervisor: row.supervisorSignedAt ? { at: row.supervisorSignedAt.toISOString(), name: row.supervisorSignedName ?? "", recordedBy: row.onPaper ? (names.get(row.supervisorSignedByUserId ?? "") ?? null) : null, day: iso(row.confirmedOn)!, note: row.supervisorNote } : null,
    notBack: row.notBackAt ? { at: row.notBackAt.toISOString(), by: names.get(row.notBackByUserId ?? "") ?? null, note: row.notBackNote } : null,
    // Between HR and the supervisor: how the days were put right is not for the form itself.
    settled: row.settledAt ? { at: row.settledAt.toISOString(), by: names.get(row.settledByUserId ?? "") ?? null, note: row.settledNote } : null,
    cancelled: row.cancelledAt ? { at: row.cancelledAt.toISOString(), by: names.get(row.cancelledByUserId ?? "") ?? null, reason: row.cancelReason ?? "" } : null,
  };
}

/** Forms this person may see: their own, their people's, and HR's kinds. */
const mine = (reader: DutyReader): Prisma.DutySignOffWhereInput => ({
  OR: [
    ...(reader.employeeId ? [{ employeeId: reader.employeeId }] : []),
    { supervisorUserId: reader.userId },
    ...DUTY_KINDS.filter((kind) => reader.canAny(...dutyHrPermissions(kind))).map((kind) => ({ kind })),
  ],
});

export type DutyTodoItem = { id: string; status: string; own: boolean; tab: "todo" | "waiting"; ask: string; name: string; about: string; expectedOn: string; notBack: boolean; at: string };

export async function listDutyTodos(organizationId: string, reader: DutyReader, today = todayIsoDate()): Promise<DutyTodoItem[]> {
  const rows = await prisma.dutySignOff.findMany({
    where: { organizationId, status: { in: [...OPEN_DUTY] }, ...mine(reader) },
    orderBy: { expectedOn: "asc" }, take: 300,
    include: { employee: { select: { user: { select: { isActive: true } } } } },
  });
  return rows.flatMap((row) => {
    const viewer = dutyViewer(reader, row.kind), expectedOn = iso(row.expectedOn)!, details = parseDutyDetails(row.details);
    const todo = dutyTodo({ ...row, expectedOn, notBack: row.notBackAt != null, employeeHasLogin: row.employee.user?.isActive === true }, viewer, today);
    return todo ? [{ id: row.id, status: row.status, own: reader.employeeId === row.employeeId, ...todo, name: details.name, about: details.about, expectedOn, notBack: row.notBackAt != null, at: (row.supervisorSignedAt ?? row.employeeSignedAt ?? row.notBackAt ?? row.createdAt).toISOString() }] : [];
  });
}

export type DutyListRow = { id: string; reference: string; kind: DutyKind; status: DutyStatus; name: string; about: string; expectedOn: string; day: string | null; notBack: boolean; supervisorUserId: string | null };
const toListRow = (row: Prisma.DutySignOffGetPayload<object>): DutyListRow => {
  const details = parseDutyDetails(row.details);
  return { id: row.id, reference: row.reference, kind: row.kind as DutyKind, status: row.status as DutyStatus, name: details.name, about: details.about, expectedOn: iso(row.expectedOn)!, day: iso(row.confirmedOn ?? row.resumedOn), notBack: row.notBackAt != null && row.employeeSignedAt == null, supervisorUserId: row.supervisorUserId };
};

/** For HR's page: everything open, then the latest finished. */
export async function listDutyForms(organizationId: string, reader: DutyReader): Promise<{ open: DutyListRow[]; finished: DutyListRow[] }> {
  const kind = { in: DUTY_KINDS.filter((k) => reader.canAny(...dutyHrPermissions(k))) };
  const [open, finished] = await Promise.all([
    prisma.dutySignOff.findMany({ where: { organizationId, kind, status: { in: [...OPEN_DUTY] } }, orderBy: { expectedOn: "asc" }, take: 300 }),
    prisma.dutySignOff.findMany({ where: { organizationId, kind, status: { in: ["COMPLETED", "CANCELLED"] } }, orderBy: { updatedAt: "desc" }, take: 50 }),
  ]);
  return { open: open.map(toListRow), finished: finished.map(toListRow) };
}

/** The form for one leave request or contract. The page it shows on has already checked who may look. */
export async function getDutyFor(organizationId: string, subject: { leaveRequestId: string } | { contractId: string }): Promise<DutyListRow | null> {
  const row = await prisma.dutySignOff.findFirst({ where: { organizationId, ...subject } });
  return row && toListRow(row);
}

/** Leave that has ended with nobody saying the person is back. HR sees all; a supervisor, their own people. */
export async function listReturnsNotConfirmed(organizationId: string, reader: DutyReader, today = todayIsoDate()): Promise<DutyListRow[]> {
  const hr = reader.canAny(...dutyHrPermissions("LEAVE"));
  const rows = await prisma.dutySignOff.findMany({
    where: { organizationId, kind: "LEAVE", status: { in: ["AWAITING_EMPLOYEE", "AWAITING_SUPERVISOR"] }, expectedOn: { lte: at(today) }, ...(hr ? {} : { supervisorUserId: reader.userId }) },
    orderBy: { expectedOn: "asc" }, take: 100,
  });
  return rows.map(toListRow);
}

/** For payroll: people on a run whose form is still open. Names and days only, never the kind of leave. */
export async function listDutyOpenForPay(organizationId: string, input: { employeeIds: string[]; periodEnd: string }): Promise<{ id: string; employeeId: string; name: string; expectedOn: string; returning: boolean; notBack: boolean }[]> {
  const rows = await prisma.dutySignOff.findMany({
    where: { organizationId, employeeId: { in: input.employeeIds }, status: { in: [...OPEN_DUTY] }, expectedOn: { lte: at(input.periodEnd < todayIsoDate() ? input.periodEnd : todayIsoDate()) } },
    orderBy: { expectedOn: "asc" },
  });
  return rows.map((row) => { const r = toListRow(row); return { id: r.id, employeeId: row.employeeId, name: r.name, expectedOn: r.expectedOn, returning: r.kind === "LEAVE", notBack: r.notBack }; });
}
