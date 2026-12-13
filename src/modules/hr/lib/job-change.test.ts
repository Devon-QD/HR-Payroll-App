import { describe, expect, it } from "vitest";

import { cannotDecide, jobChangeProblem, parseImpact, sortImpact, statusLabel, type ImpactRow, type JobChangeInput } from "./job-change";

const TODAY = "2026-12-14";
const input = (over: Partial<JobChangeInput> = {}): JobChangeInput => ({ employeeId: "e", kind: "TRANSFER", effectiveFrom: "2027-01-04", effectiveTo: "", departmentId: "d", positionId: "p", reportsToPositionId: "", referenceNumber: "", reason: "Needed there.", notes: "", ...over });

describe("what has to be filled in", () => {
  it("a move needs a day, a department and a reason", () => {
    expect(jobChangeProblem(input(), TODAY)).toBeNull();
    expect(jobChangeProblem(input({ kind: "INITIAL_APPOINTMENT" }), TODAY)).toMatch(/kind/);
    expect(jobChangeProblem(input({ effectiveFrom: "2027-02-30" }), TODAY)).toMatch(/day it takes effect/);
    expect(jobChangeProblem(input({ departmentId: "" }), TODAY)).toMatch(/department/);
    expect(jobChangeProblem(input({ reason: "ok" }), TODAY)).toMatch(/reason/);
  });
  it("acting always has an end, so it can never be left running", () => {
    const acting = { kind: "ACTING_APPOINTMENT", effectiveTo: "2027-01-31" };
    expect(jobChangeProblem(input(acting), TODAY)).toBeNull();
    expect(jobChangeProblem(input({ ...acting, effectiveTo: "" }), TODAY)).toMatch(/last day/i);
    expect(jobChangeProblem(input({ ...acting, effectiveTo: "2027-01-01" }), TODAY)).toMatch(/before the first/);
    expect(jobChangeProblem(input({ ...acting, effectiveFrom: "2026-11-01", effectiveTo: "2026-12-01" }), TODAY)).toMatch(/already ended/);
    expect(jobChangeProblem(input({ ...acting, positionId: "" }), TODAY)).toMatch(/position/);
  });
});

it("nobody decides about themself, and the proposer only when nobody else can", () => {
  const change = { proposedByUserId: "u1", employeeId: "e1" };
  expect(cannotDecide({ userId: "u2", employeeId: "e1" }, change, true)).toMatch(/about you/);
  expect(cannotDecide({ userId: "u2", employeeId: "e1" }, change, false)).toMatch(/about you/);
  expect(cannotDecide({ userId: "u1", employeeId: null }, change, true)).toMatch(/You proposed/);
  expect(cannotDecide({ userId: "u1", employeeId: null }, change, false)).toBeNull();
  expect(cannotDecide({ userId: "u2", employeeId: null }, change, true)).toBeNull();
});

it("says where a change stands", () => {
  const of = (over: object) => statusLabel({ status: "APPLIED", placement: "BESIDE", effectiveFrom: "2026-12-01", effectiveTo: "2026-12-14", problem: null, ...over }, TODAY);
  expect([of({}), of({ effectiveTo: "2026-12-13" }), of({ placement: "MOVE", effectiveTo: null }), of({ status: "APPROVED" }), of({ status: "APPROVED", problem: "x" }), of({ status: "CANCELLED", problem: "x" })]).toEqual(["In effect", "Ended", "Done", "Approved, not started", "Needs attention", "Cancelled"]);
});

it("puts what needs a person first, and drops stored rows it does not know", () => {
  const row = (area: string, state: string) => ({ area, state, text: "t", lines: [], href: null, link: null }) as ImpactRow;
  expect(sortImpact([row("PAY", "SAME"), row("LEAVE", "AUTO"), row("ACCESS", "HAND"), row("REPORTING", "RISK")]).map((r) => r.area)).toEqual(["REPORTING", "ACCESS", "LEAVE", "PAY"]);
  expect(parseImpact([row("PAY", "HAND"), row("MOON", "HAND"), row("PAY", "ODD"), null, "x"])).toEqual([row("PAY", "HAND")]);
  expect(parseImpact(null)).toEqual([]);
});
