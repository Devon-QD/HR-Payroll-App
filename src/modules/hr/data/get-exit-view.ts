import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { userNames } from "@/src/lib/user-names";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { EXCEPTION_LABEL, isOutstanding, staysInOffice, type ExceptionKind, type ExitItemState } from "@/src/modules/assets/lib/exit-assets";
import { readExitAssets } from "@/src/modules/assets/services/exit-assets";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getHandover, type Handover } from "@/src/modules/hr/services/exit-handover";

export type ExitItemView = {
  /** Null until the list is next brought up to date. */
  id: string | null;
  assetId: string;
  number: string;
  name: string;
  condition: string;
  state: ExitItemState;
  outstanding: boolean;
  added: string | null;
  staysInOffice: boolean;
  isComputer: boolean;
  outcome: string | null;
  exception: { label: string; reason: string } | null;
  steps: DidStep[];
};
export type ExitView = {
  caseId: string;
  employeeId: string;
  noticeDate: string | null;
  separationDate: string | null;
  lastWorkingDate: string | null;
  shared: boolean;
  ownCase: boolean;
  items: ExitItemView[];
  canReturn: boolean;
  /** Where equipment that comes back can go. */
  places: { id: string; name: string }[];
  canExcept: boolean;
  login: { active: boolean; exists: boolean; endsOn: string | null; followsLastDay: boolean; closedAt: string | null; problem: string | null; overdue: boolean; steps: DidStep[] };
  handover: Handover;
  /** People who can take something over. */
  people: { id: string; name: string }[];
};

const iso = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

/** The equipment, login and responsibilities of somebody with an open exit. */
export async function getExitView(organizationId: string, employeeId: string, viewer: { employeeId: string | null; can: (permission: string) => boolean }): Promise<ExitView | null> {
  const row = await prisma.employeeOffboardingCase.findFirst({ where: { organizationId, employeeId, status: { in: ["OPEN", "CLEARED"] } }, orderBy: { openedAt: "desc" } });
  if (!row) return null;
  const [items, login, handover, people, access] = await Promise.all([
    readExitAssets(prisma, row),
    prisma.user.findFirst({ where: { organizationId, employeeId }, select: { isActive: true } }),
    getHandover(organizationId, employeeId, viewer.can),
    prisma.user.findMany({
      where: {
        organizationId, isActive: true,
        employee: { id: { not: employeeId }, AND: staffOnlyEmployeeWhere(), employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] }, offboardingCases: { none: { status: { in: ["OPEN", "CLEARED"] } } } },
      },
      select: { id: true, firstName: true, lastName: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    getAssetAccess(),
  ]);
  const names = await userNames([row.accessSetByUserId, ...items.map((i) => i.exceptionByUserId)]);
  const ownCase = viewer.employeeId === employeeId;
  const today = todayIsoDate();
  return {
    caseId: row.id, employeeId, ownCase, shared: row.sharedWithEmployee,
    noticeDate: iso(row.noticeDate), separationDate: iso(row.separationDate), lastWorkingDate: iso(row.lastWorkingDate),
    items: items.map((i) => ({
      id: i.id, assetId: i.assetId, number: i.assetNumber, name: i.name, condition: i.conditionAtStart, state: i.state, outstanding: isOutstanding(i.state),
      added: i.atStart ? null : iso(i.heldSince), staysInOffice: staysInOffice(i.category), isComputer: i.category === "COMPUTER_EQUIPMENT" || i.category === "MOBILE_DEVICES", outcome: i.outcome,
      exception: i.state === "EXCEPTION" && i.exceptionKind ? { label: EXCEPTION_LABEL[i.exceptionKind as ExceptionKind] ?? "Exception", reason: i.exceptionReason ?? "" } : null,
      steps: i.state === "EXCEPTION" ? didSteps(names, [{ action: "Allowed", userId: i.exceptionByUserId, at: i.exceptionAt }]) : [],
    })),
    canReturn: access?.can("assign") ?? false,
    places: access?.can("assign") ? (await getAssetLocations()).map(({ id, name }) => ({ id, name })) : [],
    canExcept: !ownCase && (access?.can("approve_disposal") ?? false),
    login: {
      exists: login != null, active: login?.isActive ?? false, endsOn: iso(row.accessEndsOn), followsLastDay: row.accessFollowsLastDay, closedAt: iso(row.accessClosedAt), problem: row.accessProblem,
      overdue: row.accessEndsOn != null && iso(row.accessEndsOn)! < today && row.accessClosedAt == null && (login?.isActive ?? false),
      steps: row.accessEndsOn && !row.accessClosedAt ? didSteps(names, [{ action: "Closing day set", userId: row.accessSetByUserId, at: row.accessSetAt }]) : [],
    },
    handover, people: people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim() })),
  };
}
