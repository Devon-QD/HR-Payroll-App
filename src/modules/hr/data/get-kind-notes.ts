import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";
import { workAnniversary } from "@/src/lib/celebrations";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { isCommunicationEligible } from "@/src/modules/communication/announcements/lib/announcement-rules";

/** How long a shared note stays in front of the department, and a new one on My Profile. */
const SHARED_DAYS = 30;
const NEW_DAYS = 14;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

export type ThanksPerson = { userId: string; name: string; subtitle: string | null };
export type KindNoteView = { id: string; kind: "THANKS" | "ANNIVERSARY"; to: string; from: string | null; message: string | null; years: number | null; on: string; shared: boolean };

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  isActive: true,
  employee: {
    select: {
      preferredName: true,
      workforceCategory: true,
      employmentStatus: true,
      isArchived: true,
      position: { select: { title: true } },
      department: { select: { name: true } },
    },
  },
} satisfies Prisma.UserSelect;
type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;

const nameOf = (row: { firstName: string; lastName: string; employee: { preferredName: string | null } | null }) =>
  `${row.employee?.preferredName?.trim() || row.firstName} ${row.lastName}`.trim();

function canBeThanked(row: PersonRow): boolean {
  return isCommunicationEligible({
    userId: row.id,
    isActive: row.isActive,
    employeeId: row.employee ? "employee" : null,
    workforceCategory: row.employee?.workforceCategory ?? null,
    employmentStatus: row.employee?.employmentStatus ?? null,
    isArchived: row.employee?.isArchived ?? false,
    departmentId: null,
    locationId: null,
    roleIds: [],
  });
}

const toPerson = (row: PersonRow): ThanksPerson => ({
  userId: row.id,
  name: nameOf(row),
  subtitle: [row.employee?.position?.title, row.employee?.department?.name].filter(Boolean).join(" · ") || null,
});

/** People here now, by name: never the viewer, the Board or someone who has left. Name and job only. */
export async function findPeopleToThank(viewer: { userId: string; organizationId: string }, query: string): Promise<ThanksPerson[]> {
  const words = query.trim().slice(0, 60).split(/\s+/).filter(Boolean).slice(0, 3);
  if (words.join("").length < 2) return [];
  const rows = await prisma.user.findMany({
    where: {
      organizationId: viewer.organizationId,
      isActive: true,
      archivedAt: null,
      id: { not: viewer.userId },
      AND: [staffOnlyUserWhere(), ...words.map((word) => ({
        OR: [
          { firstName: { contains: word, mode: "insensitive" as const } },
          { lastName: { contains: word, mode: "insensitive" as const } },
          { employee: { preferredName: { contains: word, mode: "insensitive" as const } } },
        ],
      }))],
    },
    select: personSelect,
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    take: 30,
  });
  return rows.filter(canBeThanked).slice(0, 8).map(toPerson);
}

export async function personToThank(viewer: { userId: string; organizationId: string }, userId: string): Promise<ThanksPerson | null> {
  if (!userId || userId === viewer.userId) return null;
  const row = await prisma.user.findFirst({ where: { id: userId, organizationId: viewer.organizationId, archivedAt: null }, select: personSelect });
  return row && canBeThanked(row) ? toPerson(row) : null;
}

const noteSelect = {
  id: true,
  kind: true,
  message: true,
  years: true,
  createdAt: true,
  sharedAt: true,
  to: { select: { firstName: true, lastName: true, employee: { select: { preferredName: true } } } },
  from: { select: { firstName: true, lastName: true, employee: { select: { preferredName: true } } } },
} satisfies Prisma.KindNoteSelect;
type NoteRow = Prisma.KindNoteGetPayload<{ select: typeof noteSelect }>;

const toNote = (row: NoteRow): KindNoteView => ({
  id: row.id,
  kind: row.kind === "ANNIVERSARY" ? "ANNIVERSARY" : "THANKS",
  to: nameOf(row.to),
  from: row.from ? nameOf(row.from) : null,
  message: row.message,
  years: row.years,
  on: isoDateInTimeZone(row.createdAt),
  shared: row.sharedAt !== null,
});

/** Notes to this person, the ones they sent, and what their department chose to share. */
export async function getThanksPage(viewer: { userId: string; organizationId: string; employeeId: string | null }) {
  const me = viewer.employeeId ? await prisma.employee.findUnique({ where: { id: viewer.employeeId }, select: { departmentId: true } }) : null;
  const [received, sent, team] = await Promise.all([
    prisma.kindNote.findMany({
      where: { toUserId: viewer.userId, OR: [{ kind: "THANKS" }, { sharedAt: { not: null } }] },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: noteSelect,
    }),
    prisma.kindNote.findMany({ where: { fromUserId: viewer.userId, kind: "THANKS" }, orderBy: { createdAt: "desc" }, take: 10, select: noteSelect }),
    me?.departmentId
      ? prisma.kindNote.findMany({
          where: {
            organizationId: viewer.organizationId,
            sharedAt: { gte: ago(SHARED_DAYS) },
            toUserId: { not: viewer.userId },
            to: { isActive: true, employee: { departmentId: me.departmentId, isArchived: false } },
          },
          orderBy: { sharedAt: "desc" },
          take: 20,
          select: noteSelect,
        })
      : [],
  ]);
  return { received: received.map(toNote), sent: sent.map(toNote), team: team.map(toNote), hasDepartment: Boolean(me?.departmentId) };
}

export type MyMoments = { anniversary: { id: string; years: number; today: boolean } | null; thanks: KindNoteView[] };

/** One fixed id per person and year, so it can be shared or put away only once. */
export const anniversaryNoteId = (userId: string, date: string) => `anniversary-${userId}-${date.slice(0, 4)}`;

/** The anniversary to mark for this person now; none while they are leaving. */
export async function currentAnniversary(employeeId: string) {
  const today = todayIsoDate();
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      hireDate: true,
      isArchived: true,
      workforceCategory: true,
      employmentStatus: true,
      offboardingCases: { where: { status: { in: ["OPEN", "CLEARED"] } }, take: 1, select: { id: true } },
    },
  });
  if (!employee || employee.isArchived || employee.workforceCategory === "BOARD" || employee.offboardingCases.length > 0) return null;
  if (employee.employmentStatus !== "ACTIVE" && employee.employmentStatus !== "ON_LEAVE") return null;
  const found = workAnniversary(employee.hireDate.toISOString(), today);
  return found ? { ...found, today: found.date === today } : null;
}

/** For My Profile: their own anniversary and thanks they have not put away. */
export async function getMyMoments(userId: string, employeeId: string): Promise<MyMoments | null> {
  const [found, thanks] = await Promise.all([
    currentAnniversary(employeeId),
    prisma.kindNote.findMany({ where: { toUserId: userId, kind: "THANKS", seenAt: null, createdAt: { gte: ago(NEW_DAYS) } }, orderBy: { createdAt: "desc" }, take: 3, select: noteSelect }),
  ]);
  const id = found ? anniversaryNoteId(userId, found.date) : null;
  const dealtWith = id ? await prisma.kindNote.findUnique({ where: { id }, select: { id: true } }) : null;
  const anniversary = found && id && !dealtWith ? { id, years: found.years, today: found.today } : null;
  return anniversary || thanks.length > 0 ? { anniversary, thanks: thanks.map(toNote) } : null;
}
