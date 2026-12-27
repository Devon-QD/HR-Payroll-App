import {
  evaluateLeaveApplication,
  type AbsenceGapRule,
  type LeaveAbsenceRecord,
  type LeaveDocumentRuleSet,
  type LeaveEvaluation,
} from "@/src/modules/hr/lib/leave-document-rules";

export type LeaveDocumentContext = {
  history: LeaveAbsenceRecord[];
  holidays: string[];
  gap: AbsenceGapRule;
  today: string;
};

/**
 * The document check on the request form and Plan my leave, before sending.
 * Same rules and the same history the server uses; the server checks again
 * when the request is sent. Client-safe.
 */
export function previewLeaveDocuments(input: {
  context: LeaveDocumentContext;
  balance:
    | {
        leaveTypeId: string;
        leaveTypeName: string;
        leaveTypeCategory: string;
        requiresBalance: boolean;
        cycleStart: string;
        cycleEnd: string;
        documentRuleSet: LeaveDocumentRuleSet;
      }
    | undefined
    | null;
  startDate: string;
  endDate: string;
  /** Days charged for these dates. */
  quantity: number;
  /** Balance before this request. */
  available: number | null;
  /** The event chosen needs a document of its own. */
  eventNeedsDocument?: boolean;
}): LeaveEvaluation | null {
  const { balance } = input;
  if (!balance || !input.startDate || !input.endDate || input.endDate < input.startDate) return null;
  return evaluateLeaveApplication({
    request: {
      leaveTypeId: balance.leaveTypeId,
      leaveTypeName: balance.leaveTypeName,
      category: balance.leaveTypeCategory,
      startDate: input.startDate,
      endDate: input.endDate,
      quantity: input.quantity,
    },
    ruleSet: balance.documentRuleSet,
    history: input.context.history,
    gap: input.context.gap,
    holidays: new Set(input.context.holidays),
    // Leave without a balance has no leave year of its own, as on the server.
    leaveYear: balance.requiresBalance ? { start: balance.cycleStart.slice(0, 10), end: balance.cycleEnd.slice(0, 10) } : null,
    available: balance.requiresBalance ? input.available : null,
    requiresBalance: balance.requiresBalance,
    eventNeedsDocument: input.eventNeedsDocument,
    today: input.context.today,
  });
}
