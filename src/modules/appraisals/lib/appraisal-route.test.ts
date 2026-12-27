import { describe, expect, it } from "vitest";

import { appraisalRoute } from "@/src/modules/appraisals/lib/appraisal-route";
import { APPRAISAL_STAGES } from "@/src/modules/appraisals/lib/appraisal-flow";

const facts = { stage: "RATING" as const, employeeSubmitted: false, supervisorSubmitted: false, employeeSigned: false, supervisorSigned: false };
const names = { employee: "Riley Hart", supervisor: "Avery Stone" };

describe("appraisalRoute", () => {
  it("has exactly one step under way at every stage until it is approved", () => {
    for (const stage of APPRAISAL_STAGES) {
      const route = appraisalRoute({ ...facts, stage }, names);
      if (stage === "CANCELLED") expect(route).toBeNull();
      else expect(route!.filter((s) => s.state === "now")).toHaveLength(stage === "APPROVED" ? 0 : 1);
    }
    expect(appraisalRoute({ ...facts, stage: "APPROVED" }, names)!.every((s) => s.state === "done")).toBe(true);
  });

  it("says who is still to act, never what they rated", () => {
    expect(appraisalRoute({ ...facts, employeeSubmitted: true }, names)![0]!.who).toBe("Riley Hart has. Avery Stone still has to rate.");
    expect(appraisalRoute({ ...facts, stage: "SIGN_OFF", supervisorSigned: true }, names)![3]!.who).toBe("Avery Stone has. Riley Hart still has to sign.");
  });

  it("keeps a query inside the review step", () => {
    const route = appraisalRoute({ ...facts, stage: "QUERIED" }, { ...names, supervisor: null })!;
    expect(route[2]).toEqual({ label: "Review", who: "The supervisor answers a query", state: "now" });
  });
});
