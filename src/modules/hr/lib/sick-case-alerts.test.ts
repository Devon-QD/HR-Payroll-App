import { describe, expect, it } from "vitest";

import {
  checkSickCaseAlerts,
  closeRefusal,
  DEFAULT_SICK_CASE_ALERTS,
  nextReviewDay,
  parseSickCaseAlerts,
  sickCaseAlerts,
  type SickCaseFacts,
} from "@/src/modules/hr/lib/sick-case-alerts";

const facts: SickCaseFacts = {
  caseId: "c1",
  caseNumber: "SLC-2027-0001",
  employeeId: "e1",
  employeeName: "Riley Hart",
  lastDay: "2027-03-26",
  firstUndecided: null,
  undecidedDays: 0,
  decisionWaiting: false,
  reviewDue: null,
  certificateEnds: null,
  nisDeadline: "2027-03-07",
  nisClaimSent: true,
};
const kinds = (list: { kind: string }[]) => list.map((a) => a.kind);

describe("sick case alerts", () => {
  it("names held pay until someone decides, but not while a decision waits", () => {
    const held = sickCaseAlerts({ ...facts, firstUndecided: "2027-03-18", undecidedDays: 9 }, "2027-03-20", DEFAULT_SICK_CASE_ALERTS);
    expect(held[0]).toMatchObject({ id: "sick-decide-c1", kind: "decide", dueOn: "2027-03-18" });
    expect(held[0]!.reason).toContain("9 days from 18 Mar 2027 held with no pay");
    expect(kinds(sickCaseAlerts({ ...facts, firstUndecided: "2027-03-18", undecidedDays: 9, decisionWaiting: true }, "2027-03-20", DEFAULT_SICK_CASE_ALERTS))).not.toContain("decide");
    // Held days far ahead wait until a week before.
    expect(kinds(sickCaseAlerts({ ...facts, firstUndecided: "2027-05-01", undecidedDays: 3, lastDay: "2027-05-03" }, "2027-03-20", DEFAULT_SICK_CASE_ALERTS))).not.toContain("decide");
  });

  it("warns of a review, a certificate running out and an NIS claim not sent, by the settings", () => {
    const list = sickCaseAlerts(
      { ...facts, reviewDue: "2027-03-25", certificateEnds: "2027-03-21", nisClaimSent: false },
      "2027-03-19",
      DEFAULT_SICK_CASE_ALERTS,
    );
    expect(kinds(list)).toEqual(["nis-claim", "certificate", "review"]);
    expect(list.find((a) => a.kind === "certificate")!.title).toBe("Certificate runs out · Riley Hart");
    const later = sickCaseAlerts({ ...facts, reviewDue: "2027-03-25", certificateEnds: "2027-03-21" }, "2027-03-10", DEFAULT_SICK_CASE_ALERTS);
    expect(kinds(later)).toEqual([]);
    // A certificate covering the whole absence needs nothing.
    expect(kinds(sickCaseAlerts({ ...facts, certificateEnds: "2027-03-26" }, "2027-03-25", DEFAULT_SICK_CASE_ALERTS))).toEqual([]);
  });

  it("suggests closing once the last day is past and nothing is left", () => {
    expect(kinds(sickCaseAlerts(facts, "2027-04-01", DEFAULT_SICK_CASE_ALERTS))).toEqual([]);
    expect(kinds(sickCaseAlerts(facts, "2027-04-02", DEFAULT_SICK_CASE_ALERTS))).toEqual(["close"]);
    expect(kinds(sickCaseAlerts(facts, "2027-04-01", { ...DEFAULT_SICK_CASE_ALERTS, readyToCloseDays: 10 }))).toEqual([]);
    expect(closeRefusal({ status: "OPEN", undecidedDays: 2, decisionWaiting: false })).toContain("not decided");
    expect(closeRefusal({ status: "OPEN", undecidedDays: 0, decisionWaiting: true })).toContain("waiting");
    expect(closeRefusal({ status: "OPEN", undecidedDays: 0, decisionWaiting: false })).toBeNull();
  });

  it("works out the next review from the stage or the last review", () => {
    expect(nextReviewDay({ stageStart: "2027-03-18", every: 14, lastReview: null, lastDay: "2027-06-30" })).toBe("2027-04-01");
    expect(nextReviewDay({ stageStart: "2027-03-18", every: 14, lastReview: "2027-04-02", lastDay: "2027-06-30" })).toBe("2027-04-16");
    expect(nextReviewDay({ stageStart: "2027-03-18", every: 14, lastReview: null, lastDay: "2027-03-26" })).toBeNull();
    expect(nextReviewDay({ stageStart: "2027-03-18", every: null, lastReview: null, lastDay: "2027-06-30" })).toBeNull();
  });

  it("reads and checks the settings", () => {
    expect(parseSickCaseAlerts({ reviewWarningDays: 10, readyToCloseDays: 0 })).toEqual({ ...DEFAULT_SICK_CASE_ALERTS, reviewWarningDays: 10 });
    expect(checkSickCaseAlerts({ nisWarningDays: "2" })).toEqual({ ok: true, settings: { ...DEFAULT_SICK_CASE_ALERTS, nisWarningDays: 2 } });
    expect(checkSickCaseAlerts({ readyToCloseDays: "0" })).toEqual({ ok: false, message: "Ready to close after: a whole number of days from 1 to 365." });
  });
});
