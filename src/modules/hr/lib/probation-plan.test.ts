import { describe, expect, it } from "vitest";

import { confirmNeedsReason, planProblem, reviewProblem, suggestedReviews, type PlanInput, type ReviewInput } from "./probation-plan";

const contract = { startDate: "2026-09-01", probationEndDate: "2027-02-28" };
const plan = (over: Partial<PlanInput> = {}): PlanInput => ({ startsOn: "2026-09-01", reviewerUserId: "u", secondPerson: true, notes: "", objectives: [], reviews: [{ id: null, label: "Final review", dueOn: "2027-02-14", needsAppraisal: false }], ...over });

it("suggests reviews inside the probation and never one already gone", () => {
  expect(suggestedReviews("2026-09-01", "2027-02-28", "2026-09-02").map((r) => r.dueOn)).toEqual(["2026-11-30", "2027-02-14"]);
  expect(suggestedReviews("2026-09-01", "2027-02-28", "2026-12-14").map((r) => r.label)).toEqual(["Final review"]);
  expect(suggestedReviews("2026-09-01", "2027-02-28", "2027-02-20").map((r) => r.dueOn)).toEqual(["2027-02-28"]);
  expect(suggestedReviews("2026-12-01", "2026-12-10", "2026-12-01").map((r) => r.dueOn)).toEqual(["2026-12-10"]);
});

describe("a plan", () => {
  it("stays inside the contract and the probation", () => {
    expect(planProblem(plan(), contract)).toBeNull();
    expect(planProblem(plan({ startsOn: "2026-08-01" }), contract)).toMatch(/on or after the contract/);
    expect(planProblem(plan({ reviews: [{ id: null, label: "Late", dueOn: "2027-03-01", needsAppraisal: false }] }), contract)).toMatch(/Late must be during/);
    expect(planProblem(plan({ reviews: [] }), contract)).toMatch(/at least one/);
    expect(planProblem(plan({ reviewerUserId: "" }), contract)).toMatch(/who does/);
  });
});

describe("a review", () => {
  const review = (over: Partial<ReviewInput> = {}): ReviewInput => ({ result: "ON_TRACK", objectives: [{ text: "Learn the ledger", result: "MET" }], comments: "", recommendation: "", reference: "", appraisalId: "", ...over });
  const asked = { objectives: ["Learn the ledger"], needsAppraisal: false };
  it("answers every objective, and says what is wrong when something is", () => {
    expect(reviewProblem(review(), asked)).toBeNull();
    expect(reviewProblem(review({ objectives: [] }), asked)).toMatch(/every objective/);
    expect(reviewProblem(review({ result: "NEEDS_WORK" }), asked)).toMatch(/improve/);
    expect(reviewProblem(review({ result: "GREAT" }), asked)).toMatch(/how they are doing/);
  });
  it("needs its appraisal when the plan says so", () => {
    expect(reviewProblem(review(), { ...asked, needsAppraisal: true })).toMatch(/appraisal/);
    expect(reviewProblem(review({ appraisalId: "a" }), { ...asked, needsAppraisal: true })).toBeNull();
  });
});

it("confirming early is allowed, with a reason", () => {
  expect(confirmNeedsReason(0, "")).toBeNull();
  expect(confirmNeedsReason(1, "")).toMatch(/A review is not done yet/);
  expect(confirmNeedsReason(2, "")).toMatch(/2 reviews are/);
  expect(confirmNeedsReason(2, "Known from before.")).toBeNull();
});
