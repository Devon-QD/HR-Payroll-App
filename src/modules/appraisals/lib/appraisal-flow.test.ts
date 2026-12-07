import { describe, expect, it } from "vitest";

import {
  actionsFor,
  checkQueryAnswer,
  checkQueryReason,
  holdsRouteStep,
  nextStage,
  parseSentKeys,
  ratingVisibility,
  remindersDue,
  rolesFor,
  todoActions,
  waitingOn,
  type FlowFacts,
} from "@/src/modules/appraisals/lib/appraisal-flow";

const base: FlowFacts = {
  stage: "RATING",
  employeeId: "emp-1",
  supervisorUserId: "sup-user",
  employeeSubmitted: false,
  supervisorSubmitted: false,
  queryRaised: false,
  queryAnswered: false,
  employeeSigned: false,
  supervisorSigned: false,
};

const employee = { userId: "emp-user", employeeId: "emp-1", isHr: false };
const supervisor = { userId: "sup-user", employeeId: "sup-emp", isHr: false };
const hr = { userId: "hr-user", employeeId: "hr-emp", isHr: true, isHrReviewer: true };
const gm = { userId: "gm-user", employeeId: "gm-emp", isHr: false, isFinalApprover: true };
const stranger = { userId: "x-user", employeeId: "x-emp", isHr: false };

describe("who can see an appraisal", () => {
  it("is the employee, the supervisor, HR and the GM only", () => {
    expect(rolesFor(employee, base)).toEqual(["employee"]);
    expect(rolesFor(supervisor, base)).toEqual(["supervisor"]);
    expect(rolesFor(hr, base)).toEqual(["hr", "hr_reviewer"]);
    expect(rolesFor(gm, base)).toEqual(["gm"]);
    expect(rolesFor(stranger, base)).toEqual([]);
  });

  it("HR looking at their own appraisal is only the employee", () => {
    expect(rolesFor({ userId: "emp-user", employeeId: "emp-1", isHr: true }, base)).toEqual(["employee"]);
  });
});

describe("blind rating", () => {
  it("neither side sees the other's ratings until both have submitted", () => {
    const employeeDone = { ...base, employeeSubmitted: true };
    expect(ratingVisibility(["employee"], employeeDone)).toEqual({ employeeRatings: true, supervisorRatings: false, finalRatings: false });
    expect(ratingVisibility(["supervisor"], employeeDone)).toEqual({ employeeRatings: false, supervisorRatings: true, finalRatings: false });
    expect(ratingVisibility(["hr"], employeeDone)).toEqual({ employeeRatings: false, supervisorRatings: false, finalRatings: false });
  });

  it("both see both once both have submitted; the employee sees finals after finalising", () => {
    const both = { ...base, stage: "FINALISING" as const, employeeSubmitted: true, supervisorSubmitted: true };
    expect(ratingVisibility(["employee"], both)).toEqual({ employeeRatings: true, supervisorRatings: true, finalRatings: false });
    expect(ratingVisibility(["supervisor"], both)).toEqual({ employeeRatings: true, supervisorRatings: true, finalRatings: true });
    const review = { ...both, stage: "EMPLOYEE_REVIEW" as const };
    expect(ratingVisibility(["employee"], review).finalRatings).toBe(true);
    expect(ratingVisibility(["gm"], review)).toEqual({ employeeRatings: true, supervisorRatings: true, finalRatings: true });
  });
});

describe("the whole path", () => {
  it("goes rating → finalising → review → query → sign-off → HR → GM → approved", () => {
    let facts: FlowFacts = { ...base };
    const step = (event: Parameters<typeof nextStage>[1], patch: Partial<FlowFacts> = {}) => {
      const result = nextStage(facts, event);
      expect(result.ok).toBe(true);
      if (result.ok) facts = { ...facts, ...patch, stage: result.stage };
      return facts.stage;
    };

    expect(actionsFor(["employee"], facts)).toContain("SELF_RATE");
    expect(actionsFor(["supervisor"], facts)).toContain("SUPERVISOR_RATE");
    expect(step({ type: "EMPLOYEE_SUBMITTED" }, { employeeSubmitted: true })).toBe("RATING");
    expect(actionsFor(["employee"], facts)).not.toContain("SELF_RATE");
    expect(step({ type: "SUPERVISOR_SUBMITTED" }, { supervisorSubmitted: true })).toBe("FINALISING");
    expect(actionsFor(["supervisor"], facts)).toContain("FINALISE");
    expect(actionsFor(["employee"], facts)).toEqual([]);
    expect(step({ type: "FINALISED" })).toBe("EMPLOYEE_REVIEW");
    expect(actionsFor(["employee"], facts)).toEqual(["ACCEPT", "QUERY"]);
    expect(step({ type: "QUERIED" }, { queryRaised: true })).toBe("QUERIED");
    expect(actionsFor(["supervisor"], facts)).toEqual(["ANSWER_QUERY"]);
    expect(step({ type: "QUERY_ANSWERED" }, { queryAnswered: true })).toBe("SIGN_OFF");
    expect(actionsFor(["employee"], facts)).toEqual(["EMPLOYEE_SIGN"]);
    expect(step({ type: "SUPERVISOR_SIGNED" }, { supervisorSigned: true })).toBe("SIGN_OFF");
    expect(step({ type: "EMPLOYEE_SIGNED" }, { employeeSigned: true })).toBe("HR_REVIEW");
    expect(actionsFor(["hr"], facts)).toEqual(["CANCEL", "DELETE"]);
    expect(actionsFor(["hr", "hr_reviewer"], facts)).toEqual(["HR_APPROVE", "RETURN", "CANCEL", "DELETE"]);
    expect(actionsFor(["gm"], facts)).toEqual([]);
    expect(step({ type: "HR_APPROVED" })).toBe("GM_APPROVAL");
    expect(actionsFor(["gm"], facts)).toEqual(["GM_APPROVE", "RETURN"]);
    expect(step({ type: "GM_APPROVED" })).toBe("APPROVED");
    expect(actionsFor(["hr", "gm"], facts)).toEqual(["DELETE"]);
    expect(waitingOn(facts)).toBe("Approved and locked");
  });

  it("allows one query only", () => {
    const facts = { ...base, stage: "EMPLOYEE_REVIEW" as const, queryRaised: true, queryAnswered: true };
    expect(actionsFor(["employee"], facts)).toEqual(["ACCEPT"]);
    const result = nextStage(facts, { type: "QUERIED" });
    expect(result.ok).toBe(false);
  });

  it("accepting goes straight to signing", () => {
    expect(nextStage({ ...base, stage: "EMPLOYEE_REVIEW" }, { type: "ACCEPTED" })).toEqual({ ok: true, stage: "SIGN_OFF" });
  });

  it("refuses events out of order", () => {
    expect(nextStage(base, { type: "FINALISED" }).ok).toBe(false);
    expect(nextStage({ ...base, employeeSubmitted: true }, { type: "EMPLOYEE_SUBMITTED" }).ok).toBe(false);
    expect(nextStage({ ...base, stage: "SIGN_OFF" }, { type: "HR_APPROVED" }).ok).toBe(false);
    expect(nextStage({ ...base, stage: "APPROVED" }, { type: "CANCELLED" }).ok).toBe(false);
    expect(nextStage({ ...base, stage: "HR_REVIEW" }, { type: "GM_APPROVED" }).ok).toBe(false);
  });

  it("HR or the GM can return it to the supervisor", () => {
    expect(nextStage({ ...base, stage: "HR_REVIEW" }, { type: "RETURNED" })).toEqual({ ok: true, stage: "FINALISING" });
    expect(nextStage({ ...base, stage: "GM_APPROVAL" }, { type: "RETURNED" })).toEqual({ ok: true, stage: "FINALISING" });
    expect(nextStage({ ...base, stage: "SIGN_OFF" }, { type: "RETURNED" }).ok).toBe(false);
  });

  it("an HR officer who is the supervisor can't do the HR review", () => {
    const facts = { ...base, stage: "HR_REVIEW" as const };
    expect(actionsFor(["supervisor", "hr", "hr_reviewer"], facts)).not.toContain("HR_APPROVE");
  });

  it("HR can change the supervisor only before finalising is done", () => {
    expect(actionsFor(["hr"], base)).toContain("CHANGE_SUPERVISOR");
    expect(actionsFor(["hr"], { ...base, stage: "FINALISING" })).toContain("CHANGE_SUPERVISOR");
    expect(actionsFor(["hr"], { ...base, stage: "EMPLOYEE_REVIEW" })).not.toContain("CHANGE_SUPERVISOR");
  });

  it("To do lists only the person's own steps", () => {
    expect(todoActions(["hr"], base)).toEqual([]);
    expect(todoActions(["employee"], base)).toEqual(["SELF_RATE"]);
  });
});

describe("route holders", () => {
  it("is the named person, or anyone with the permission", () => {
    const viewer = { userId: "u1", permissions: ["people.manage"] };
    expect(holdsRouteStep({ userId: "u1", capabilityCode: null }, viewer)).toBe(true);
    expect(holdsRouteStep({ userId: "u2", capabilityCode: "people.manage" }, viewer)).toBe(false);
    expect(holdsRouteStep({ userId: null, capabilityCode: "people.manage" }, viewer)).toBe(true);
    expect(holdsRouteStep({ userId: null, capabilityCode: "payroll.manage" }, viewer)).toBe(false);
    expect(holdsRouteStep(null, viewer)).toBe(false);
  });
});

describe("query checks", () => {
  it("needs a reason and an answer", () => {
    expect(checkQueryReason("too short")).toMatch(/at least/);
    expect(checkQueryReason("The rating for attendance ignores my approved leave.")).toBeNull();
    expect(checkQueryAnswer({ outcome: "", response: "" })).toHaveProperty("queryOutcome");
    expect(checkQueryAnswer({ outcome: "KEPT", response: "" })).toHaveProperty("queryResponse");
    expect(checkQueryAnswer({ outcome: "ADJUSTED", response: "Raised attendance to 4." })).toEqual({});
  });
});

describe("reminders", () => {
  const input = {
    stage: "RATING" as const,
    employeeSubmitted: false,
    supervisorSubmitted: false,
    employeeSigned: false,
    supervisorSigned: false,
    selfDueDate: "2026-12-10",
    supervisorDueDate: "2026-12-17",
    completeByDate: "2026-12-31",
    today: "2026-12-07",
    sent: new Set<string>(),
  };

  it("reminds 7, 3 and 1 days before each due date", () => {
    expect(remindersDue(input)).toEqual([{ target: "employee", key: "employee:self:3", dueDate: "2026-12-10", daysLeft: 3 }]);
    expect(remindersDue({ ...input, today: "2026-12-10" })).toEqual([
      { target: "supervisor", key: "supervisor:rate:7", dueDate: "2026-12-17", daysLeft: 7 },
    ]);
  });

  it("sends each reminder once, and once when overdue", () => {
    expect(remindersDue({ ...input, sent: parseSentKeys("employee:self:3") })).toEqual([]);
    expect(remindersDue({ ...input, today: "2026-12-12" })).toEqual([
      { target: "employee", key: "employee:self:overdue", dueDate: "2026-12-10", daysLeft: -2 },
    ]);
  });

  it("stops reminding whoever has done their part", () => {
    expect(remindersDue({ ...input, employeeSubmitted: true })).toEqual([]);
    expect(remindersDue({ ...input, stage: "APPROVED" })).toEqual([]);
  });
});
