import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { isLeaveOverlapBlockingStatus } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";
import {
  evaluateLeaveApplication,
  type LeaveAbsenceRecord,
  type LeaveDocumentRuleSet,
  type LeaveEvaluation,
} from "@/src/modules/hr/lib/leave-document-rules";

const COUNTED_STATUSES = (
  ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] as const
).filter((status) => isLeaveOverlapBlockingStatus(status));

const DAY_MS = 86_400_000;

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** A leave type's document rules, as the check reads them. */
export async function loadLeaveDocumentRuleSet(leaveTypeId: string): Promise<LeaveDocumentRuleSet> {
  const type = await prisma.leaveType.findUniqueOrThrow({
    where: { id: leaveTypeId },
    select: {
      documentRulesMatch: true,
      missingDocumentMode: true,
      documentDueDays: true,
      documentReminderDays: true,
      allowsDocumentWaiver: true,
      documentRules: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          kind: true,
          days: true,
          count: true,
          dayBasis: true,
          period: true,
          periodMonths: true,
          documentKindId: true,
          documentKind: { select: { name: true } },
        },
      },
    },
  });
  return {
    match: type.documentRulesMatch,
    missingDocumentMode: type.missingDocumentMode,
    documentDueDays: type.documentDueDays,
    documentReminderDays: type.documentReminderDays,
    allowsDocumentWaiver: type.allowsDocumentWaiver,
    rules: type.documentRules.map((rule) => ({
      kind: rule.kind,
      days: rule.days == null ? null : Number(rule.days.toString()),
      count: rule.count,
      dayBasis: rule.dayBasis,
      period: rule.period,
      periodMonths: rule.periodMonths,
      documentKindId: rule.documentKindId,
      documentKindName: rule.documentKind?.name ?? null,
    })),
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
}): Promise<LeaveEvaluation> {
  const [ruleSet, rules] = await Promise.all([
    loadLeaveDocumentRuleSet(input.leaveTypeId),
    getLeaveRules(input.organizationId),
  ]);
  const months = historyMonthsFor(ruleSet);
  const from = new Date(input.startDate.getTime() - months * 31 * DAY_MS);
  const today = todayIsoDate();
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const latest = input.endDate > todayDate ? input.endDate : todayDate;
  const to = new Date(latest.getTime() + 120 * DAY_MS);
  const [rows, holidays] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        status: { in: [...COUNTED_STATUSES] },
        ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}),
        endDate: { gte: from },
        startDate: { lte: to },
        OR: [{ leaveTypeId: input.leaveTypeId }, { leaveType: { category: input.category as never } }],
      },
      select: {
        leaveTypeId: true,
        startDate: true,
        endDate: true,
        requestedQuantity: true,
        leaveType: { select: { category: true } },
      },
    }),
    getOrganizationHolidayDatesInRange({ organizationId: input.organizationId, startDate: from, endDate: to }),
  ]);
  const history: LeaveAbsenceRecord[] = rows.map((row) => ({
    leaveTypeId: row.leaveTypeId,
    category: row.leaveType.category,
    startDate: iso(row.startDate),
    endDate: iso(row.endDate),
    quantity: Number(row.requestedQuantity.toString()),
  }));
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
    history,
    gap: { days: rules.absenceGapDays, basis: rules.absenceGapBasis },
    holidays: new Set(holidays),
    leaveYear: input.leaveYear ? { start: iso(input.leaveYear.start), end: iso(input.leaveYear.end) } : null,
    available: input.available,
    requiresBalance: input.requiresBalance,
    today,
  });
}
