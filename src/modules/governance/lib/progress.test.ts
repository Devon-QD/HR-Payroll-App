import { describe, expect, it } from "vitest";

import type { GovernedRequest, GovernedStage } from "@/src/modules/governance/data/my-tasks";
import { progressOf } from "./progress";

const stage = (key: string, status: GovernedStage["status"], over: Partial<GovernedStage> = {}): GovernedStage => ({ key, name: key, action: "APPROVE", own: false, status, officers: [], statements: [], trace: [], note: null, heldTaskId: null, ...over });
const officer = (name: string, canAct = false) => ({ taskId: name, name, positionTitle: null, capacity: "PRIMARY", onBehalfOfName: null, canAct, canReassign: false, since: "2026-12-01T00:00:00Z" });
const request = (stages: GovernedStage[], over: Partial<GovernedRequest> = {}) => ({ instanceId: "i", startedAt: "2026-12-01T00:00:00Z", workflowName: "Leave", version: 1, status: "ACTIVE", outcome: null, stages, history: [], employeeNotified: null, act: null, canReassign: false, ...over }) as GovernedRequest;

describe("the employee's progress view", () => {
  it("says where it is, with whom, and how far along", () => {
    const p = progressOf(request([stage("Supervisor", "DONE", { statements: [{ text: "Signed", comment: "Enjoy it", at: "2026-12-02T00:00:00Z" }] }), stage("Skipped", "SKIPPED"), stage("Manager", "CURRENT", { officers: [officer("Femi Noel")] }), stage("HR", "WAITING")]), { outstanding: ["Send your medical certificate"] });
    expect(p).toMatchObject({ tone: "moving", headline: "Manager", detail: "With Femi Noel", done: 1, total: 3, todo: ["Send your medical certificate"], comments: [{ text: "Enjoy it", stage: "Supervisor" }] });
    expect(p.steps.map((s) => s.state)).toEqual(["DONE", "NOW", "NEXT"]);
  });

  it("puts their own part first", () => {
    const p = progressOf(request([stage("Answer", "CURRENT", { action: "RESPOND", own: true, officers: [officer("Maya James", true)] })], { act: { taskId: "t", action: "RESPOND", stageName: "Answer" } as GovernedRequest["act"] }));
    expect(p).toMatchObject({ tone: "you", headline: "Waiting for you", todo: ["Read it and give your answer"] });
  });

  it("a hold is somebody else's to fix", () => {
    expect(progressOf(request([stage("Manager", "HELD", { note: "Nobody holds the authority." })]))).toMatchObject({ tone: "held", todo: [], detail: expect.stringContaining("HR") });
  });

  it("finished, returned and signed", () => {
    expect(progressOf(request([stage("a", "DONE")], { outcome: "REJECTED" }), { outstanding: ["Send it"] })).toMatchObject({ tone: "bad", headline: "Not approved", todo: [] });
    expect(progressOf(request([stage("a", "DONE")], { outcome: "RETURNED" }))).toMatchObject({ tone: "you", todo: ["Correct it and send it again"] });
    const signed = progressOf(request([stage("Sign", "DONE", { action: "ACKNOWLEDGE", own: true, statements: [{ text: "x", comment: null, at: "2026-12-05T00:00:00Z" }] })], { outcome: "APPROVED" }), { finished: "Finished" });
    expect(signed).toMatchObject({ headline: "Finished", acknowledgedAt: "2026-12-05T00:00:00Z" });
  });
});
