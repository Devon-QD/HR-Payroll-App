import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EMPTY_LEAVE_EVENT, judgeLeaveEvent, LeaveEventFields, whoSeesLeaveEvent } from "./leave-event-fields";
import type { LeaveEventVersionInUse } from "@/src/modules/hr/lib/leave-event";

const version: LeaveEventVersionInUse = {
  id: "v", version: 1, effectiveFrom: "2027-01-01", approversSeeDetails: false,
  kinds: [{ id: "k", key: "death", name: "Death in the family", helpText: "Tell your supervisor first.", relationships: ["Parent"], asksEventDate: true, daysAllowed: 4, dayBasis: "CHARGEABLE", maxEvents: null, period: null, periodMonths: null, startsWithinDaysBefore: null, startsWithinDaysAfter: null, needsDocument: true, documentKindId: "d", documentKindName: "Death certificate" }],
};
const full = { key: "death", relationship: "Parent", eventDate: "2027-03-01", note: "" };
const judge = (more: object = {}) => judgeLeaveEvent({ version, draft: full, leaveTypeId: "t", contractId: "c", startDate: "2027-03-02", endDate: "2027-03-04", quantity: 3, history: [], pastRecord: false, ...more });

describe("the event on the request form", () => {
  it("is ready only when everything asked for is there and within the limit", () => {
    expect(judge()).toMatchObject({ ready: true, check: { usedDays: 0, requestedDays: 3 } });
    expect(judge({ draft: EMPTY_LEAVE_EVENT })).toMatchObject({ ready: false, missing: { field: "eventKindId" } });
    expect(judge({ draft: { ...full, eventDate: "" } })).toMatchObject({ ready: false, missing: { field: "eventDate" } });
    expect(judge({ quantity: 5 }).ready).toBe(false);
  });
  it("lets HR leave it out when recording past leave, or give it past the limit", () => {
    expect(judge({ pastRecord: true, draft: EMPTY_LEAVE_EVENT }).ready).toBe(true);
    expect(judge({ pastRecord: true, quantity: 9 }).ready).toBe(true);
    expect(judge({ pastRecord: true, draft: { ...full, relationship: "" } }).ready).toBe(false);
  });
  it("shows what is left, the document and who can read it", () => {
    const html = renderToStaticMarkup(createElement(LeaveEventFields, { version, draft: full, state: judge(), isOnBehalf: false, optional: false, onChange: () => undefined }));
    expect(html).toContain("1 of 4 days for this event left after this.");
    expect(html).toContain("Needs a document: Death certificate.");
    expect(html).toContain("only you and HR can see this");
    // A supervisor isn't told what was taken before, so no figure is claimed.
    const supervisor = renderToStaticMarkup(createElement(LeaveEventFields, { version, draft: full, state: judge({ history: null }), isOnBehalf: true, optional: false, onChange: () => undefined }));
    expect(supervisor).not.toContain("left after this");
    expect(supervisor).toContain("Up to 4 days for this event, counting any already taken for it.");
    expect(whoSeesLeaveEvent(true, true)).toContain("the people deciding this request");
  });
});
