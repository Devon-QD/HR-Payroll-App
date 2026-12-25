import { describe, expect, it } from "vitest";

import { payRunProgressSteps } from "./pay-run-overview-visuals";

const base = {
  createdAt: "2026-12-14T10:00:00.000Z",
  approvedAt: null,
  postedAt: null,
  people: [{ action: "Created", name: "Hana Officer", at: "2026-12-14T10:00:00.000Z" }],
};
const states = (input: Parameters<typeof payRunProgressSteps>[0]) => payRunProgressSteps(input).map((s) => s.state);

describe("payRunProgressSteps", () => {
  it("a draft with things to check says how many, and who made it", () => {
    const steps = payRunProgressSteps({ ...base, status: "DRAFT", toCheck: 3 });
    expect(steps.map((s) => s.state)).toEqual(["done", "current", "todo", "todo", "todo"]);
    expect(steps[0]!.name).toContain("Hana Officer");
    expect(steps[1]!.detail).toBe("3 things to look at");
    expect(steps[2]!.detail).toBe("Not approved yet");
    expect(steps[3]!.detail).toBe("Not posted yet");
  });

  it("a draft with nothing to check waits for approval", () => {
    expect(states({ ...base, status: "DRAFT", toCheck: 0 })).toEqual(["done", "done", "current", "todo", "todo"]);
  });

  it("other tabs, which don't work out the problems, point to the overview", () => {
    expect(payRunProgressSteps({ ...base, status: "DRAFT" })[1]!.detail).toBe("Listed on Overview");
  });

  it("a posted run names the approver and poster, and waits for paying", () => {
    const steps = payRunProgressSteps({
      ...base,
      status: "POSTED",
      approvedAt: "2026-12-15T10:00:00.000Z",
      postedAt: "2026-12-16T10:00:00.000Z",
      people: [
        ...base.people,
        { action: "Approved", name: "Ari Approver", at: "2026-12-15T10:00:00.000Z" },
        { action: "Posted", name: null, at: "2026-12-16T10:00:00.000Z" },
      ],
    });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "current"]);
    expect(steps[2]!.detail).toBe("Approved by ");
    expect(steps[2]!.name).toContain("Ari Approver");
    expect(steps[3]!.detail).toContain("Posted (name not recorded)");
  });

  it("a posted run with no approval stamp still counts as approved", () => {
    expect(states({ ...base, status: "POSTED", postedAt: "2026-12-16T10:00:00.000Z" })[2]).toBe("done");
  });

  it("a reconciled or closed run is complete", () => {
    for (const status of ["RECONCILED", "CLOSED"]) {
      expect(states({ ...base, status, postedAt: "2026-12-16T10:00:00.000Z" }).every((s) => s === "done")).toBe(true);
    }
  });
});
