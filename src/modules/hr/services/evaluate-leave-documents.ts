import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { isLeaveOverlapBlockingStatus } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";
import {
  LEAVE_DOCUMENT_RULES_SELECT,
  toLeaveDocumentRule,
  evaluateLeaveApplication,
  type AbsenceGapRule,
  type LeaveAbsenceRecord,
  type LeaveDocumentRuleSet,
  type LeaveEvaluation,
} from "@/src/modules/hr/lib/leave-document-rules";

const COUNTED_STATUSES = (
  ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] as const
).filter((status) => isLeaveOverlapBlockingStatus(status));

const DAY_MS = 86_400_000;

type Db = Prisma.TransactionClient | typeof prisma;

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** A leave type's document rules, as the check reads them. */
export async function loadLeaveDocumentRuleSet(leaveTypeId: string, db: Db = prisma): Promise<LeaveDocumentRuleSet> {
  const type = await db.leaveType.findUniqueOrThrow({
    where: { id: leaveTypeId },
    select: {
      documentRulesMatch: true,
      missingDocumentMode: true,
      documentDueDays: true,
      documentReminderDays: true,
      allowsDocumentWaiver: true,
      documentRules: LEAVE_DOCUMENT_RULES_SELECT,
    },
  });
  return {
    match: type.documentRulesMatch,
    missingDocumentMode: type.missingDocumentMode,
    documentDueDays: type.documentDueDays,
    documentReminderDays: type.documentReminderDays,
    allowsDocumentWaiver: type.allowsDocumentWaiver,
    rules: type.documentRules.map(toLeaveDocumentRule),
  };
}

/** Months of history the rules need (the longest window, at least 13). */
export function historyMonthsFor(ruleSet: LeaveDocumentRuleSet): number {
  return Math.max(13, ...ruleSet.rules.map((rule) => (rule.periodMonths ?? 0) + 1));
}

/**
 * The leave rules check for one request, with the person's other pending and
 * final leave (never the request itself when its dates are being changed).
 */
export async function evaluateLeaveDocuments(input: {
  organizationId: string;
  employeeId: string;
  leaveTypeId: string;
  leaveTypeName: string;
  category: string;
  startDate: Date;
  endDate: Date;
  quantity: number;
  /** Changing a request's dates: leave it out of its own history. */
  excludeRequestId?: string | null;
  leaveYear: { start: Date; end: Date } | null;
  available: number | null;
  requiresBalance: boolean;
  /** The event the leave is for needs a document of its own. */
  eventNeedsDocument?: boolean;
  /** Trying a policy: earlier leave that is only assumed. */
  assumedHistory?: LeaveAbsenceRecord[];
}, db: Db = prisma): Promise<LeaveEvaluation> {
  const [ruleSet, rules] = await Promise.all([
    loadLeaveDocumentRuleSet(input.leaveTypeId, db),
    getLeaveRules(input.organizationId, db),
  ]);
  const context = await loadLeaveDocumentContext({
    organizationId: input.organizationId,
    employeeId: input.employeeId,
    months: historyMonthsFor(ruleSet),
    around: { start: input.startDate, end: input.endDate },
    excludeRequestId: input.excludeRequestId ?? null,
    rules,
  }, db);
  return evaluateLeaveApplication({
    request: {
      leaveTypeId: input.leaveTypeId,
      leaveTypeName: input.leaveTypeName,
      category: input.category,
      startDate: iso(input.startDate),
      endDate: iso(input.endDate),
      quantity: input.quantity,
    },
    ruleSet,
    history: [...context.history, ...(input.assumedHistory ?? [])],
    gap: context.gap,
    holidays: new Set(context.holidays),
    leaveYear: input.leaveYear ? { start: iso(input.leaveYear.start), end: iso(input.leaveYear.end) } : null,
    available: input.available,
    requiresBalance: input.requiresBalance,
    eventNeedsDocument: input.eventNeedsDocument,
    today: context.today,
  });
}

/**
 * What the document rules need about one person: their other leave (pending
 * or final) in the window, public holidays, the gap that still counts as one
 * absence, and today. Shared by the server check and the request form, so
 * both judge the same way.
 */
export async function loadLeaveDocumentContext(input: {
  organizationId: string;
  employeeId: string;
  months: number;
  /** The dates being asked for; null for the form (it does not know them yet). */
  around: { start: Date; end: Date } | null;
  excludeRequestId?: string | null;
  rules?: Awaited<ReturnType<typeof getLeaveRules>>;
}, db: Db = prisma): Promise<{ history: LeaveAbsenceRecord[]; holidays: string[]; gap: AbsenceGapRule; today: string }> {
  const rules = input.rules ?? (await getLeaveRules(input.organizationId, db));
  const today = todayIsoDate();
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const start = input.around && input.around.start < todayDate ? input.around.start : todayDate;
  const end = input.around && input.around.end > todayDate ? input.around.end : todayDate;
  const from = new Date(start.getTime() - input.months * 31 * DAY_MS);
  // The form looks a year ahead; a request looks a few months past its end.
  const to = new Date(end.getTime() + (input.around ? 120 : 400) * DAY_MS);
  const [rows, holidays] = await Promise.all([
    db.leaveRequest.findMany({
      where: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        status: { in: [...COUNTED_STATUSES] },
        ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}),
        endDate: { gte: from },
        startDate: { lte: to },
      },
      select: {
        leaveTypeId: true,
        startDate: true,
        endDate: true,
        requestedQuantity: true,
        leaveType: { select: { category: true } },
      },
    }),
    getOrganizationHolidayDatesInRange({ organizationId: input.organizationId, startDate: from, endDate: to, db }),
  ]);
  return {
    history: rows.map((row) => ({
      leaveTypeId: row.leaveTypeId,
      category: row.leaveType.category,
      startDate: iso(row.startDate),
      endDate: iso(row.endDate),
      quantity: Number(row.requestedQuantity.toString()),
    })),
    holidays: [...holidays],
    gap: { days: rules.absenceGapDays, basis: rules.absenceGapBasis },
    today,
  };
}
