import { describe, expect, it } from "vitest";

import { payRunProgressSteps } from "./pay-run-overview-visuals";

const base = {
  createdAt: "2026-12-14T10:00:00.000Z",
  approvedAt: null,
  postedAt: null,
  people: [{ action: "Created", name: "Hana Officer", at: "2026-12-14T10:00:00.000Z" }],
};

describe("payRunProgressSteps", () => {
  it("a draft waits for approval and says so", () => {
    const steps = payRunProgressSteps({ ...base, status: "DRAFT" });
    expect(steps.map((s) => s.state)).toEqual(["done", "current", "todo", "todo"]);
    expect(steps[0]!.name).toContain("Hana Officer");
    expect(steps[1]!.detail).toBe("Not approved yet");
    expect(steps[2]!.detail).toBe("Not posted yet");
  });

  it("a posted run names the approver and poster, and waits for matching", () => {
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
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "current"]);
    expect(steps[1]!.detail).toBe("Approved by ");
    expect(steps[1]!.name).toContain("Ari Approver");
    expect(steps[2]!.detail).toContain("Posted (name not recorded)");
  });

  it("a posted run with no approval stamp still counts as approved", () => {
    const steps = payRunProgressSteps({ ...base, status: "POSTED", postedAt: "2026-12-16T10:00:00.000Z" });
    expect(steps[1]!.state).toBe("done");
  });

  it("a reconciled or closed run is complete", () => {
    for (const status of ["RECONCILED", "CLOSED"]) {
      const steps = payRunProgressSteps({ ...base, status, postedAt: "2026-12-16T10:00:00.000Z" });
      expect(steps.every((s) => s.state === "done")).toBe(true);
    }
  });
});
