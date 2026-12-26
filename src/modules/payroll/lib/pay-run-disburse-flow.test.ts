import { describe, expect, it } from "vitest";

import { payRunBankSteps, unsentBankFile } from "./pay-run-disburse-flow";

const base = { status: "POSTED", prepared: false, markedSent: false, matched: false };
const states = (input: Partial<typeof base>) => payRunBankSteps({ ...base, ...input }).map((step) => step.state);

describe("payRunBankSteps", () => {
  it("goes Prepare, Send, Match, one at a time", () => {
    expect(states({})).toEqual(["current", "todo", "todo"]);
    expect(states({ prepared: true })).toEqual(["done", "current", "todo"]);
    expect(states({ prepared: true, markedSent: true })).toEqual(["done", "done", "current"]);
    expect(states({ prepared: true, markedSent: true, matched: true })).toEqual(["done", "done", "done"]);
  });

  it("is all done once the run is matched", () => {
    expect(states({ status: "RECONCILED", prepared: true })).toEqual(["done", "done", "done"]);
  });

  it("shows what really happened on a closed run, with nothing waiting", () => {
    expect(states({ status: "CLOSED", prepared: true })).toEqual(["done", "todo", "todo"]);
    expect(states({ status: "CLOSED", prepared: true, markedSent: true })).toEqual(["done", "done", "todo"]);
  });
});

describe("unsentBankFile", () => {
  const file = { status: "PENDING_APPROVAL", adapterKind: "FIRST_CITIZENS_IMPORT" };
  it("finds a bank file still to be sent, not one entered by hand", () => {
    expect(unsentBankFile([{ status: "READY_FOR_APPROVAL", adapterKind: "MANUAL_REGISTER" }, file])).toBe(file);
    expect(unsentBankFile([{ status: "READY_FOR_APPROVAL", adapterKind: "FIRST_CITIZENS_MANUAL_WORKSHEET" }])).toBeNull();
  });
  it("leaves out files that were sent or cancelled", () => {
    for (const status of ["RELEASED", "RECONCILED", "CANCELLED", "INVALIDATED"]) expect(unsentBankFile([{ ...file, status }])).toBeNull();
  });
});
