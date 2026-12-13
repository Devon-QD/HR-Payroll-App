import { prisma } from "@/lib/prisma";
import {
  CONFIDENTIAL_PERMISSION,
  DESK_BY_CODE,
  type DeskCode,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  confidentialHandlers,
  HELPDESK_SETTING_CODE,
  type HelpDeskSettings,
  parseHelpDeskSettings,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { findUsersWithAnyPermission } from "@/src/modules/hr/data/find-users-with-permission";

/**
 * Who works each desk, who handles confidential requests, holidays and
 * delegations. Board members are payroll-only: never desk handlers.
 */

export type DeskPerson = { id: string; name: string; email: string };

export const HELPDESK_WORKFLOW_KEY = "helpdesk";

export async function loadHelpDeskSettings(organizationId: string): Promise<HelpDeskSettings> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: HELPDESK_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parseHelpDeskSettings(row && row.status === "ACTIVE" ? row.value : null);
}

async function withoutBoard<T extends { id: string }>(users: T[]): Promise<T[]> {
  if (users.length === 0) return users;
  const board = await prisma.user.findMany({
    where: { id: { in: users.map((u) => u.id) }, employee: { workforceCategory: "BOARD" } },
    select: { id: true },
  });
  const excluded = new Set(board.map((b) => b.id));
  return users.filter((u) => !excluded.has(u.id));
}

/** Active, non-Board holders of any of the permission codes. */
export async function usersHolding(organizationId: string, codes: string[]): Promise<DeskPerson[]> {
  const users = await withoutBoard(await findUsersWithAnyPermission(organizationId, codes));
  return users.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`, email: u.email }));
}

export async function deskHandlers(organizationId: string, desk: DeskCode): Promise<DeskPerson[]> {
  return usersHolding(organizationId, [DESK_BY_CODE[desk].permission]);
}

/** Ordered confidential handlers (lead first) — named in settings, or every holder. */
export async function loadConfidentialHandlers(
  organizationId: string,
  settings?: HelpDeskSettings,
): Promise<DeskPerson[]> {
  const [holders, resolved] = await Promise.all([
    usersHolding(organizationId, [CONFIDENTIAL_PERMISSION]),
    settings ? Promise.resolve(settings) : loadHelpDeskSettings(organizationId),
  ]);
  const byId = new Map(holders.map((h) => [h.id, h]));
  return confidentialHandlers(resolved, holders.map((h) => h.id)).map((id) => byId.get(id)!);
}

export async function loadHolidaySet(organizationId: string, from: Date): Promise<Set<string>> {
  const rows = await prisma.organizationHoliday.findMany({
    where: { organizationId, isActive: true },
    select: { holidayDate: true, isRecurring: true },
  });
  const set = new Set<string>();
  const years = [from.getUTCFullYear(), from.getUTCFullYear() + 1];
  for (const row of rows) {
    const key = row.holidayDate.toISOString().slice(0, 10);
    set.add(key);
    if (row.isRecurring) for (const y of years) set.add(`${y}${key.slice(4)}`);
  }
  return set;
}

/**
 * Workflow-engine delegations for help-desk assignment: a dated DELEGATION
 * (for every workflow, or the `helpdesk` key) hands work over; an ALTERNATE
 * applies only while the person is away (approved leave today or ON_LEAVE).
 * Same rules as leave routing; one hop.
 */
export async function loadDelegateResolver(organizationId: string, asOf = new Date()): Promise<(userId: string) => string | null> {
  const day = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()));
  const [delegations, away, onLeave] = await Promise.all([
    prisma.workflowDelegation.findMany({
      where: {
        organizationId,
        revokedAt: null,
        // Scoped temporary signing authority never covers help-desk work.
        reference: null,
        OR: [{ workflowKey: null }, { workflowKey: HELPDESK_WORKFLOW_KEY }],
        startsOn: { lte: asOf },
        AND: [{ OR: [{ endsOn: null }, { endsOn: { gte: day } }] }],
      },
      orderBy: { createdAt: "desc" },
      select: { kind: true, fromUserId: true, toUserId: true },
    }),
    prisma.leaveRequest.findMany({
      where: { organizationId, status: { in: ["APPROVED", "RECEIVED"] }, startDate: { lte: day }, endDate: { gte: day } },
      select: { employee: { select: { user: { select: { id: true } } } } },
    }),
    prisma.user.findMany({
      where: { organizationId, employee: { employmentStatus: "ON_LEAVE" } },
      select: { id: true },
    }),
  ]);
  const unavailable = new Set<string>([
    ...away.map((a) => a.employee.user?.id).filter((x): x is string => !!x),
    ...onLeave.map((u) => u.id),
  ]);
  return (userId: string) => {
    const delegation = delegations.find((d) => d.kind === "DELEGATION" && d.fromUserId === userId);
    if (delegation) return delegation.toUserId;
    if (unavailable.has(userId)) {
      const alternate = delegations.find((d) => d.kind === "ALTERNATE" && d.fromUserId === userId);
      if (alternate) return alternate.toUserId;
    }
    return null;
  };
}

export async function userNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, firstName: true, lastName: true },
  });
  return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
}
