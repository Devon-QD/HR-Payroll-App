import { describe, expect, it } from "vitest";

import { appraisalGraph } from "@/src/modules/governance/lib/graph-edit";
import { validateGraph } from "@/src/modules/governance/lib/graph";
import { stage } from "@/src/modules/governance/lib/fixture";
import { appealProblem, appraisalRequestType, appraisalWorkflowProblem, governedVisibility, listAction, partOf, shortStage } from "./appraisal-governed";

const graph = appraisalGraph();
const at = (key: string) => graph.stages.find((s) => s.key === key)!;
const calm = { supervisorUserId: "sup", unanswered: false };

describe("an appraisal on a Workflow Studio route", () => {
  it("the workflow made from today's route is sound", () => {
    expect(validateGraph(graph).filter((i) => i.level === "error")).toEqual([]);
    expect(appraisalWorkflowProblem(graph)).toBeNull();
    expect(appraisalWorkflowProblem({ ...graph, stages: graph.stages.filter((s) => s.action !== "EVALUATE") })).toContain("no evaluation");
    expect(appraisalWorkflowProblem({ ...graph, stages: graph.stages.map((s) => (s.key === "review" ? { ...s, needsDocument: true } : s)) })).toContain("supporting document");
  });

  it("each stage opens its own part", () => {
    expect(partOf(at("self"), graph, "emp", calm)).toBe("SELF");
    expect(partOf(at("evaluate"), graph, "sup", calm)).toBe("SUPERVISOR");
    expect(partOf(at("finals"), graph, "sup", calm)).toBe("FINALS");
    expect(partOf(at("answer"), graph, "sup", { ...calm, unanswered: true })).toBe("ANSWER");
    expect(partOf(at("employee"), graph, "emp", calm)).toBe("SIGN_EMPLOYEE");
    expect(partOf(at("supervisor"), graph, "sup", calm)).toBe("SIGN_SUPERVISOR");
    // Someone else's signature is not the supervisor's.
    expect(partOf(at("supervisor"), graph, "other", calm)).toBe("STAGE");
    const two = { ...graph, stages: [...graph.stages, stage({ key: "second", action: "EVALUATE" })] };
    expect(partOf(two.stages.at(-1)!, two, "sup", calm)).toBe("REVIEWER");
    expect(listAction({ action: "ACKNOWLEDGE", own: true, assigneeUserId: "emp" }, calm)).toBe("EMPLOYEE_SIGN");
  });

  it("keeps the short stage in step", () => {
    expect(shortStage(["SELF_ASSESS", "EVALUATE"], false)).toBe("RATING");
    expect(shortStage(["MODERATE"], false)).toBe("FINALISING");
    expect(shortStage(["MODERATE"], true)).toBe("QUERIED");
    expect(shortStage(["REVIEW"], false)).toBe("HR_REVIEW");
    expect(shortStage([], false)).toBeNull();
  });

  const nothing = { own: false, parts: [] as const, supervisor: false, bothIn: false, shared: false, privateChecks: false };
  it("rates blind", () => {
    expect(governedVisibility({ ...nothing, parts: ["REVIEWER"], bothIn: true })).toEqual({ employeeRatings: false, supervisorRatings: false, finalRatings: false, reviews: false });
    expect(governedVisibility({ ...nothing, parts: ["SUPERVISOR"], supervisor: true })).toMatchObject({ employeeRatings: false, supervisorRatings: true, finalRatings: false });
    expect(governedVisibility(nothing)).toMatchObject({ employeeRatings: false, supervisorRatings: false, finalRatings: false });
    expect(governedVisibility({ ...nothing, bothIn: true })).toMatchObject({ employeeRatings: true, supervisorRatings: true, finalRatings: true, reviews: true });
  });

  it("the employee sees results when they are shared, and never other reviews", () => {
    const own = { ...nothing, own: true };
    expect(governedVisibility({ ...own, bothIn: true })).toEqual({ employeeRatings: true, supervisorRatings: true, finalRatings: false, reviews: false });
    expect(governedVisibility({ ...own, bothIn: true, privateChecks: true })).toMatchObject({ supervisorRatings: false, finalRatings: false });
    expect(governedVisibility({ ...own, bothIn: true, privateChecks: true, shared: true })).toEqual({ employeeRatings: true, supervisorRatings: true, finalRatings: true, reviews: false });
  });

  it("an appeal is open for a time, once", () => {
    const now = new Date("2026-12-27T12:00:00Z"), until = new Date("2026-12-30T12:00:00Z");
    expect(appealProblem({ stage: "APPROVED", appealUntil: until, appeals: [] }, now)).toBeNull();
    expect(appealProblem({ stage: "APPROVED", appealUntil: until, appeals: [{ status: "WITHDRAWN" }, { status: "RETURNED" }] }, now)).toBeNull();
    expect(appealProblem({ stage: "HR_REVIEW", appealUntil: until, appeals: [] }, now)).toContain("finished");
    expect(appealProblem({ stage: "APPROVED", appealUntil: null, appeals: [] }, now)).toContain("not open");
    expect(appealProblem({ stage: "APPROVED", appealUntil: new Date("2026-12-26T00:00:00Z"), appeals: [] }, now)).toContain("passed");
    expect(appealProblem({ stage: "APPROVED", appealUntil: until, appeals: [{ status: "PENDING" }] }, now)).toContain("already waiting");
    expect(appealProblem({ stage: "APPROVED", appealUntil: until, appeals: [{ status: "NOT_UPHELD" }] }, now)).toContain("already been appealed");
  });

  it("each kind asks for its own workflow", () => {
    expect([appraisalRequestType(null), appraisalRequestType("PROBATION"), appraisalRequestType("nonsense")]).toEqual(["appraisal", "appraisal.probation", "appraisal"]);
  });
});
