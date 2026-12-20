import { describe, expect, it } from "vitest";

import {
  absenceGapDays,
  addWorkingDays,
  checkLeaveDocumentRule,
  documentHoldsFinalDecision,
  evaluateLeaveApplication,
  groupAbsences,
  leaveDocumentOutstanding,
  canAddLeaveDocument,
  describeLeaveDocumentRule,
  leaveDocumentNoticeDue,
  leaveDocumentStatus,
  leaveDocumentWaivable,
  summariseLeaveDocumentRules,
  type LeaveDocumentRule,
  type LeaveDocumentRuleSet,
  type LeaveEvaluationInput,
} from "@/src/modules/hr/lib/leave-document-rules";

const NO_HOLIDAYS = new Set<string>();
const GAP = { days: 2, basis: "WORKING" as const };

function rule(partial: Partial<LeaveDocumentRule> & Pick<LeaveDocumentRule, "kind">): LeaveDocumentRule {
  return { days: null, count: null, dayBasis: "CHARGEABLE", period: null, periodMonths: null, documentKindId: null, documentKindName: null, ...partial };
}

function ruleSet(rules: LeaveDocumentRule[], extra: Partial<LeaveDocumentRuleSet> = {}): LeaveDocumentRuleSet {
  return { match: "ANY", rules, missingDocumentMode: "BEFORE_FINAL", documentDueDays: null, documentReminderDays: null, allowsDocumentWaiver: false, ...extra };
}

// Monday 1 March 2027 is a Monday.
function input(partial: Partial<LeaveEvaluationInput> = {}): LeaveEvaluationInput {
  return {
    request: { leaveTypeId: "sick", leaveTypeName: "Sick leave", category: "SICK", startDate: "2027-03-03", endDate: "2027-03-04", quantity: 2 },
    ruleSet: ruleSet([rule({ kind: "CONTINUOUS_OVER", days: 2, documentKindName: "Medical certificate" })]),
    history: [],
    gap: GAP,
    holidays: NO_HOLIDAYS,
    leaveYear: { start: "2027-01-01", end: "2027-12-31" },
    available: 10,
    requiresBalance: true,
    ...partial,
  };
}

describe("gaps between absences", () => {
  it("counts only working days between, so a weekend does not break an absence", () => {
    // Friday 5 March to Monday 8 March: nothing in between that is a working day.
    expect(absenceGapDays("2027-03-05", "2027-03-08", "WORKING", NO_HOLIDAYS)).toBe(0);
    expect(absenceGapDays("2027-03-05", "2027-03-08", "CALENDAR", NO_HOLIDAYS)).toBe(2);
  });

  it("leaves public holidays out of a working-day gap", () => {
    expect(absenceGapDays("2027-03-01", "2027-03-04", "WORKING", NO_HOLIDAYS)).toBe(2);
    expect(absenceGapDays("2027-03-01", "2027-03-04", "WORKING", new Set(["2027-03-02"]))).toBe(1);
  });

  it("is 0 when requests touch or overlap", () => {
    expect(absenceGapDays("2027-03-02", "2027-03-03", "WORKING", NO_HOLIDAYS)).toBe(0);
    expect(absenceGapDays("2027-03-05", "2027-03-03", "WORKING", NO_HOLIDAYS)).toBe(0);
  });

  it("joins requests into one absence within the gap and starts a new one after it", () => {
    const records = [
      { startDate: "2027-03-01", endDate: "2027-03-02" },
      { startDate: "2027-03-05", endDate: "2027-03-05" }, // 2 working days back at work
      { startDate: "2027-03-15", endDate: "2027-03-16" },
    ];
    expect(groupAbsences(records, GAP, NO_HOLIDAYS).map((group) => group.length)).toEqual([2, 1]);
    expect(groupAbsences(records, { days: 1, basis: "WORKING" }, NO_HOLIDAYS).map((group) => group.length)).toEqual([1, 1, 1]);
  });
});

describe("documents for one absence", () => {
  it("does not ask for a document at or under the limit", () => {
    const result = evaluateLeaveApplication(input());
    expect(result.documents.required).toBe(false);
    expect(result.documents.reasons).toEqual([]);
    expect(result.documents.checks[0]?.met).toBe(false);
  });

  it("asks once two short requests back to back pass the limit (no splitting round it)", () => {
    const result = evaluateLeaveApplication(
      input({ history: [{ leaveTypeId: "sick", category: "SICK", startDate: "2027-03-01", endDate: "2027-03-02", quantity: 2 }] }),
    );
    expect(result.absence).toMatchObject({ from: "2027-03-01", to: "2027-03-04", chargeableDays: 4, requests: 2, continuesEarlier: true });
    expect(result.documents.required).toBe(true);
    expect(result.documents.documentKinds).toEqual(["Medical certificate"]);
    expect(result.documents.reasons[0]?.text).toContain("4 days");
  });

  it("joins pending and approved sick leave of any sick type, but not vacation", () => {
    const result = evaluateLeaveApplication(
      input({
        history: [
          { leaveTypeId: "sick-2", category: "SICK", startDate: "2027-03-01", endDate: "2027-03-01", quantity: 1 },
          { leaveTypeId: "vac", category: "VACATION", startDate: "2027-03-02", endDate: "2027-03-02", quantity: 1 },
        ],
      }),
    );
    expect(result.absence.chargeableDays).toBe(3);
    expect(result.documents.required).toBe(true);
  });

  it("counts calendar days when the rule says so", () => {
    // Thursday to Monday: 2 chargeable working days, 5 calendar days.
    const result = evaluateLeaveApplication(
      input({
        request: { leaveTypeId: "sick", leaveTypeName: "Sick leave", category: "SICK", startDate: "2027-03-04", endDate: "2027-03-08", quantity: 3 },
        ruleSet: ruleSet([rule({ kind: "CONTINUOUS_OVER", days: 4, dayBasis: "CALENDAR" })]),
      }),
    );
    expect(result.absence.calendarDays).toBe(5);
    expect(result.documents.required).toBe(true);
    expect(result.documents.documentKinds).toEqual(["Supporting document"]);
  });

  it("always asks when the rule is ALWAYS", () => {
    expect(evaluateLeaveApplication(input({ ruleSet: ruleSet([rule({ kind: "ALWAYS" })]) })).documents.required).toBe(true);
  });

  it("never asks when there are no rules", () => {
    expect(evaluateLeaveApplication(input({ ruleSet: ruleSet([]) })).documents.required).toBe(false);
  });
});

describe("documents over a period", () => {
  const earlier = [
    { leaveTypeId: "sick", category: "SICK", startDate: "2027-01-11", endDate: "2027-01-12", quantity: 2 },
    { leaveTypeId: "sick", category: "SICK", startDate: "2027-02-08", endDate: "2027-02-09", quantity: 2 },
  ];

  it("totals this leave in the leave year", () => {
    const result = evaluateLeaveApplication(
      input({ history: earlier, ruleSet: ruleSet([rule({ kind: "TOTAL_OVER", days: 5, period: "LEAVE_YEAR" })]) }),
    );
    expect(result.documents.required).toBe(true);
    expect(result.documents.reasons[0]?.text).toContain("6 days");
  });

  it("totals only the last N months", () => {
    const result = evaluateLeaveApplication(
      input({ history: earlier, ruleSet: ruleSet([rule({ kind: "TOTAL_OVER", days: 5, period: "LAST_MONTHS", periodMonths: 1 })]) }),
    );
    // Only the February request and this one are inside 5 Feb – 4 Mar.
    expect(result.documents.checks[0]).toMatchObject({ met: false });
    expect(result.documents.checks[0]?.text).toContain("4 days");
  });

  it("counts separate absences", () => {
    const rules = ruleSet([rule({ kind: "ABSENCES_OVER", count: 2, period: "LEAVE_YEAR" })]);
    expect(evaluateLeaveApplication(input({ history: earlier, ruleSet: rules })).documents.required).toBe(true);
    expect(evaluateLeaveApplication(input({ history: earlier.slice(0, 1), ruleSet: rules })).documents.required).toBe(false);
  });

  it("counts leave across a year end in the last N months", () => {
    const result = evaluateLeaveApplication(
      input({
        request: { leaveTypeId: "sick", leaveTypeName: "Sick leave", category: "SICK", startDate: "2027-01-05", endDate: "2027-01-05", quantity: 1 },
        history: [{ leaveTypeId: "sick", category: "SICK", startDate: "2026-12-14", endDate: "2026-12-15", quantity: 2 }],
        ruleSet: ruleSet([rule({ kind: "TOTAL_OVER", days: 2, period: "LAST_MONTHS", periodMonths: 3 })]),
      }),
    );
    expect(result.documents.required).toBe(true);
  });
});

describe("balance and carrying on", () => {
  it("asks when the request uses up the balance", () => {
    const rules = ruleSet([rule({ kind: "ORDINARY_USED_UP" })]);
    expect(evaluateLeaveApplication(input({ ruleSet: rules, available: 2 })).documents.required).toBe(true);
    expect(evaluateLeaveApplication(input({ ruleSet: rules, available: 3 })).documents.required).toBe(false);
    expect(evaluateLeaveApplication(input({ ruleSet: rules, available: null, requiresBalance: false })).documents.required).toBe(false);
  });

  it("asks for each continuation of an earlier absence", () => {
    const rules = ruleSet([rule({ kind: "CONTINUES_EARLIER", documentKindName: "Continuing medical certificate" })]);
    const history = [{ leaveTypeId: "sick", category: "SICK", startDate: "2027-03-01", endDate: "2027-03-02", quantity: 2 }];
    expect(evaluateLeaveApplication(input({ ruleSet: rules, history })).documents.documentKinds).toEqual(["Continuing medical certificate"]);
    expect(evaluateLeaveApplication(input({ ruleSet: rules })).documents.required).toBe(false);
  });
});

describe("combining rules", () => {
  const both = [rule({ kind: "CONTINUOUS_OVER", days: 1 }), rule({ kind: "ORDINARY_USED_UP" })];

  it("ANY asks when one rule is met", () => {
    expect(evaluateLeaveApplication(input({ ruleSet: ruleSet(both) })).documents.required).toBe(true);
  });

  it("ALL asks only when every rule is met", () => {
    expect(evaluateLeaveApplication(input({ ruleSet: ruleSet(both, { match: "ALL" }) })).documents.required).toBe(false);
    expect(evaluateLeaveApplication(input({ ruleSet: ruleSet(both, { match: "ALL" }), available: 2 })).documents.required).toBe(true);
  });
});

describe("missing documents", () => {
  const evaluation = evaluateLeaveApplication(input({ ruleSet: ruleSet([rule({ kind: "ALWAYS" })]) }));

  it("is outstanding until a file, a paper copy or a waiver", () => {
    const base = { evaluation, attachmentCount: 0, physicalDocumentReceived: false, waived: false };
    expect(leaveDocumentOutstanding(base)).toBe(true);
    expect(leaveDocumentOutstanding({ ...base, attachmentCount: 1 })).toBe(false);
    expect(leaveDocumentOutstanding({ ...base, physicalDocumentReceived: true })).toBe(false);
    expect(leaveDocumentOutstanding({ ...base, waived: true })).toBe(false);
    expect(leaveDocumentOutstanding({ ...base, evaluation: null })).toBe(false);
  });

  it("holds the final decision only in BEFORE_FINAL", () => {
    const base = { attachmentCount: 0, physicalDocumentReceived: false, waived: false };
    expect(documentHoldsFinalDecision({ ...base, evaluation })).toContain("waits for the supporting document");
    const after = evaluateLeaveApplication(input({ ruleSet: ruleSet([rule({ kind: "ALWAYS" })], { missingDocumentMode: "AFTER_FINAL" }) }));
    expect(documentHoldsFinalDecision({ ...base, evaluation: after })).toBeNull();
    expect(documentHoldsFinalDecision({ ...base, attachmentCount: 1, evaluation })).toBeNull();
  });

  it("uses the defaults: 5 working days to bring it, reminder every 2 days", () => {
    expect(evaluation.documents).toMatchObject({ dueDays: 5, reminderDays: 2, mode: "BEFORE_FINAL" });
    // Friday 5 March + 5 working days = Friday 12 March; a holiday on the Monday pushes it to the 15th.
    expect(addWorkingDays("2027-03-05", 5, NO_HOLIDAYS)).toBe("2027-03-12");
    expect(addWorkingDays("2027-03-05", 5, new Set(["2027-03-08"]))).toBe("2027-03-15");
  });

  it("keeps today's behaviour when a leave type has no mode set", () => {
    const old = evaluateLeaveApplication(input({ ruleSet: ruleSet([rule({ kind: "ALWAYS" })], { missingDocumentMode: null }) }));
    expect(old.documents.mode).toBe("BEFORE_SUBMIT");
  });
});

describe("checking a typed rule", () => {
  it("accepts a clean rule", () => {
    expect(checkLeaveDocumentRule({ kind: "TOTAL_OVER", days: "5", period: "LAST_MONTHS", periodMonths: "6", dayBasis: "CALENDAR" })).toEqual({
      ok: true,
      rule: { kind: "TOTAL_OVER", days: 5, count: null, dayBasis: "CALENDAR", period: "LAST_MONTHS", periodMonths: 6, documentKindId: null },
    });
  });

  it("refuses a missing number", () => {
    expect(checkLeaveDocumentRule({ kind: "CONTINUOUS_OVER", days: "" }).ok).toBe(false);
    expect(checkLeaveDocumentRule({ kind: "ABSENCES_OVER", count: "1.5" }).ok).toBe(false);
    expect(checkLeaveDocumentRule({ kind: "TOTAL_OVER", days: 3, period: "LAST_MONTHS" }).ok).toBe(false);
    expect(checkLeaveDocumentRule({ kind: "NOPE" }).ok).toBe(false);
  });
});

describe("request page status", () => {
  const legacy = { requiresDocument: true, documentRequiredAfter: "2", requestedQuantity: "3" };
  const files = { attachmentCount: 0, physicalDocumentReceived: false, waived: false };

  it("judges requests sent before the leave rules by the old setting", () => {
    expect(leaveDocumentStatus({ evaluation: null, legacy, ...files })).toMatchObject({ required: true, outstanding: true, mode: "BEFORE_SUBMIT", holdsFinal: false });
    expect(leaveDocumentStatus({ evaluation: null, legacy: { ...legacy, requestedQuantity: "2" }, ...files }).required).toBe(false);
  });

  it("uses the saved evaluation when there is one, and a waiver satisfies it", () => {
    const evaluation = evaluateLeaveApplication(input({ request: { ...input().request, endDate: "2027-03-05", quantity: 3 }, today: "2027-03-05" }));
    const status = leaveDocumentStatus({ evaluation, legacy: { ...legacy, requiresDocument: false }, ...files });
    expect(status).toMatchObject({ required: true, outstanding: true, holdsFinal: true, documentKinds: ["Medical certificate"], reminderDays: 2 });
    expect(status.dueOn).toBe("2027-03-12");
    expect(leaveDocumentStatus({ evaluation, legacy, ...files, waived: true }).outstanding).toBe(false);
  });
});

describe("who can add or waive", () => {
  it("lets the person, HR or the route add while the leave is live", () => {
    expect(canAddLeaveDocument({ status: "APPROVED", isOwner: true, canManageLeave: false, isOnRoute: false })).toBe(true);
    expect(canAddLeaveDocument({ status: "PENDING_APPROVAL", isOwner: false, canManageLeave: false, isOnRoute: true })).toBe(true);
    expect(canAddLeaveDocument({ status: "REJECTED", isOwner: true, canManageLeave: true, isOnRoute: true })).toBe(false);
    expect(canAddLeaveDocument({ status: "APPROVED", isOwner: false, canManageLeave: false, isOnRoute: false })).toBe(false);
  });

  it("waives only where the leave type allows it and something is missing", () => {
    expect(leaveDocumentWaivable({ status: "RECEIVED", outstanding: true, allowsWaiver: true })).toBe(true);
    expect(leaveDocumentWaivable({ status: "RECEIVED", outstanding: true, allowsWaiver: false })).toBe(false);
    expect(leaveDocumentWaivable({ status: "RECEIVED", outstanding: false, allowsWaiver: true })).toBe(false);
    expect(leaveDocumentWaivable({ status: "CANCELLED", outstanding: true, allowsWaiver: true })).toBe(false);
  });
});

describe("reminders and overdue", () => {
  const base = { dueOn: "2027-03-12", sentOn: "2027-03-05", reminderDays: 2 };

  it("reminds every few days, numbered so each is sent once", () => {
    expect(leaveDocumentNoticeDue({ ...base, today: "2027-03-06" })).toBeNull();
    expect(leaveDocumentNoticeDue({ ...base, today: "2027-03-07" })).toEqual({ kind: "remind", number: 1 });
    expect(leaveDocumentNoticeDue({ ...base, today: "2027-03-08" })).toEqual({ kind: "remind", number: 1 });
    expect(leaveDocumentNoticeDue({ ...base, today: "2027-03-09" })).toEqual({ kind: "remind", number: 2 });
  });

  it("is overdue the day after the due date, and reminders can be off", () => {
    expect(leaveDocumentNoticeDue({ ...base, today: "2027-03-12" })).toEqual({ kind: "remind", number: 3 });
    expect(leaveDocumentNoticeDue({ ...base, today: "2027-03-13" })).toEqual({ kind: "overdue" });
    expect(leaveDocumentNoticeDue({ ...base, reminderDays: 0, today: "2027-03-09" })).toBeNull();
  });
});

describe("rules in plain words", () => {
  it("describes each rule and a set", () => {
    const absence = rule({ kind: "CONTINUOUS_OVER", days: 2, documentKindName: "Medical certificate" });
    const total = rule({ kind: "TOTAL_OVER", days: 10, period: "LAST_MONTHS", periodMonths: 12, dayBasis: "CALENDAR" });
    expect(describeLeaveDocumentRule(absence)).toBe("One absence longer than 2 days → Medical certificate");
    expect(describeLeaveDocumentRule(total)).toBe("More than 10 calendar days in 12 months → Supporting document");
    expect(summariseLeaveDocumentRules({ match: "ANY", rules: [] })).toBe("No document required");
    expect(summariseLeaveDocumentRules({ match: "ALL", rules: [absence, total] })).toMatch(/^All of: /);
  });
});
