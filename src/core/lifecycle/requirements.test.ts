import { describe, expect, it, vi } from "vitest";
import { blockersFor, collectFacts, readinessByArea, type RequirementFact } from "./requirements";

const fact = (over: Partial<RequirementFact>): RequirementFact => ({
  key: "payroll.salary",
  area: "PAYROLL",
  label: "Salary",
  state: "OUTSTANDING",
  reason: null,
  gates: ["AREA"],
  waitingOn: "PAYROLL",
  href: null,
  ...over,
});
const leave = fact({ key: "leave.route", area: "LEAVE", state: "MET" });

describe("lifecycle requirements", () => {
  it("keeps leave ready when the salary is missing", () => {
    const areas = readinessByArea([fact({}), leave]);
    expect(areas.map((a) => [a.area, a.ready])).toEqual([["LEAVE", true], ["PAYROLL", false]]);
  });

  it("does not hold back commencement for a payroll-only requirement", () => {
    expect(blockersFor([fact({})], "COMMENCE")).toEqual([]);
  });

  it("does not let optional work block, however much is open", () => {
    expect(readinessByArea([fact({ gates: [] })])[0].ready).toBe(true);
  });

  it("treats entered but unchecked as not ready", () => {
    expect(readinessByArea([fact({ state: "AWAITING_CHECK" })])[0].ready).toBe(false);
  });

  it("leaves out areas nobody reported on", () => {
    expect(readinessByArea([leave]).map((a) => a.area)).toEqual(["LEAVE"]);
  });

  it("reports a failing module as unknown and blocks clearance, without losing the others", async () => {
    const onError = vi.fn();
    const facts = await collectFacts(
      [
        { area: "ASSETS", label: "Assets", load: async () => { throw new Error("down"); } },
        { area: "LEAVE", label: "Leave", load: async () => [leave] },
      ],
      null,
      onError,
    );
    expect(onError).toHaveBeenCalledOnce();
    expect(facts).toContainEqual(leave);
    expect(blockersFor(facts, "FINAL_CLEARANCE").map((f) => f.area)).toEqual(["ASSETS"]);
  });

  it("refuses two modules claiming the same requirement", async () => {
    const provider = { area: "LEAVE" as const, label: "Leave", load: async () => [leave] };
    await expect(collectFacts([provider, provider], null)).rejects.toThrow("leave.route");
  });
});
