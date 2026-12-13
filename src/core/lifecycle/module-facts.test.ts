import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { blockersFor, readinessByArea } from "./requirements";
import { assetFacts } from "@/src/modules/assets/data/asset-lifecycle-facts";
import { accessFact, contractFact, probationFact } from "@/src/modules/hr/data/hr-lifecycle-facts";
import { payrollFacts } from "@/src/modules/payroll/data/payroll-lifecycle-facts";
import { policyFacts } from "@/src/modules/signoff/data/policy-lifecycle-facts";

const TODAY = "2026-12-13";
const contract = { status: "ACTIVE", startDate: "2026-06-15", probationEndDate: null, confirmed: false };

describe("what each module reports", () => {
  it("payroll: calls a missing salary unknown, and blocks payroll only", () => {
    const facts = payrollFacts("e", { hasContract: true, hasProfile: true, blockingIssues: ["Current contract has no base salary."] });
    expect(facts[0]).toMatchObject({ state: "OUTSTANDING", reason: "No salary has been entered yet. It is unknown, not zero." });
    expect(facts[1].state).toBe("MET");
    expect(readinessByArea(facts)).toMatchObject([{ area: "PAYROLL", ready: false }]);
    expect(blockersFor(facts, "COMMENCE")).toEqual([]);
  });

  it("payroll: a missing profile is a problem even when nothing else is", () => {
    const facts = payrollFacts("e", { hasContract: true, hasProfile: false, blockingIssues: [] });
    expect(blockersFor(facts, "AREA").map((f) => f.reason)).toEqual(["Payroll profile not set up."]);
  });

  it("payroll: no contract informs but does not contradict payroll", () => {
    expect(readinessByArea(payrollFacts("e", { hasContract: false, hasProfile: true, blockingIssues: [] }))[0].ready).toBe(true);
  });

  it("assets: equipment is only asked back from someone leaving", () => {
    expect(blockersFor(assetFacts("e", { held: 2, unconfirmed: 0, exit: null }), "FINAL_CLEARANCE")).toEqual([]);
    expect(blockersFor(assetFacts("e", { held: 2, unconfirmed: 0, exit: [{ state: "OPEN" }, { state: "CLEARED" }] }), "FINAL_CLEARANCE")).toHaveLength(1);
    expect(blockersFor(assetFacts("e", { held: 1, unconfirmed: 0, exit: [{ state: "EXCEPTION" }] }), "FINAL_CLEARANCE")).toEqual([]);
  });

  it("policies: someone who can't sign is not reported as having signed", () => {
    expect(policyFacts({ canSign: false, policiesForEveryone: 1, waiting: [], today: TODAY })[0].state).toBe("OUTSTANDING");
    expect(policyFacts({ canSign: true, policiesForEveryone: 1, waiting: [{ title: "Conduct", signBy: "2026-12-01" }], today: TODAY })[0]).toMatchObject({
      waitingOn: "EMPLOYEE",
      reason: "Still to do: Conduct. 1 overdue.",
    });
  });

  it("contract: prepared is not the same as active", () => {
    expect(contractFact("e", contract, TODAY).state).toBe("MET");
    expect(contractFact("e", { ...contract, status: "DRAFT" }, TODAY).state).toBe("AWAITING_CHECK");
    expect(contractFact("e", null, TODAY).state).toBe("OUTSTANDING");
  });

  it("probation: blocks only once it has ended undecided, from the same date as Home", () => {
    const facts = (probationEndDate: string, confirmed = false) => probationFact("e", { ...contract, probationEndDate, confirmed }, TODAY);
    expect(blockersFor(facts("2027-01-31"), "AREA")).toEqual([]);
    expect(blockersFor(facts("2026-12-12"), "AREA")).toHaveLength(1);
    expect(facts("2026-12-12", true)[0].state).toBe("MET");
    expect(facts("2026-10-01")).toEqual([]);
  });

  it("access: a login still working blocks clearance, but having none blocks nobody", () => {
    expect(blockersFor([accessFact(true, true)], "FINAL_CLEARANCE")).toHaveLength(1);
    expect(blockersFor([accessFact(false, false)], "AREA")).toEqual([]);
  });
});
