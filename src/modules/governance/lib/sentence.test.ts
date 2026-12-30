import { describe, expect, it } from "vitest";

import { makeOrg, request, stage } from "./fixture";
import { linearGraph, validateGraph } from "./graph";
import { simulate } from "./plan";
import { graphOf, parseSentence, sentenceOf, sentenceText, type Sentence } from "./sentence";

const vacation: Sentence = { steps: [{ key: null, verb: "ACKNOWLEDGE", who: { kind: "SUPERVISOR" }, moveOnDays: 3 }, { key: null, verb: "APPROVE", who: { kind: "POSITION", positionId: "gm" }, moveOnDays: null }], tellBetween: true, reminderDays: 2 };

describe("a policy as a sentence", () => {
  it("keeps HR in capitals in the middle of a sentence", () => {
    const text = sentenceText({ ...vacation, tellBetween: false, steps: [vacation.steps[0]!, { key: null, verb: "APPROVE", who: { kind: "PERMISSION", code: "leave.manage" }, moveOnDays: null }] }, { positions: new Map() });
    expect(text).toMatch(/, then HR approves\.$/);
  });
  it("comes back the same after it is saved", () => {
    const graph = graphOf(vacation);
    expect(validateGraph(graph).filter((i) => i.level === "error")).toEqual([]);
    const back = sentenceOf(graph)!;
    expect({ ...back, steps: back.steps.map((s) => ({ ...s, key: null })) }).toEqual(vacation);
    expect(sentenceOf(graphOf(back, graph))).toEqual(back);
    expect(parseSentence(JSON.parse(JSON.stringify(back)))).toEqual(back);
  });
  it("reads as plain words", () => {
    expect(sentenceText(vacation, makeOrg())).toBe("The direct supervisor acknowledges, then others in between are told, then the General Manager approves.");
  });
  it("keeps a stage's key and name when another is put in front of it", () => {
    const before = linearGraph([stage({ key: "stage1", name: "GM sign-off" })]);
    const s = sentenceOf(before)!;
    const after = graphOf({ ...s, steps: [{ key: null, verb: "ACKNOWLEDGE", who: { kind: "SUPERVISOR" }, moveOnDays: null }, ...s.steps] }, before);
    expect(after.stages.map((x) => [x.key, x.name])).toEqual([["stage2", "Acknowledgement"], ["stage1", "GM sign-off"]]);
  });
  it("leaves alone what it cannot say", () => {
    for (const over of [{ needsNote: true }, { independent: true }, { selector: { kind: "USER" as const, userId: "u-gm" } }, { condition: { match: "ALL" as const, tests: [{ field: "days", op: "gt" as const, value: 5 }] } }, { escalateAfterHours: 30 }, { mandatory: false }]) {
      expect(sentenceOf(linearGraph([stage({ key: "a", ...over })]))).toBeNull();
    }
  });
  it("refuses nonsense from a browser", () => {
    for (const bad of [null, {}, { steps: [] }, { steps: [{ verb: "DELETE", who: { kind: "SUPERVISOR" } }] }, { steps: [{ verb: "APPROVE", who: { kind: "POSITION" } }] }]) expect(parseSentence(bad)).toBeNull();
  });
});

describe("the person at the top, and the senior manager", () => {
  const route = (who: string, topDecider: string | null, sentence = vacation, requestType = "leave.vacation") => {
    const org = makeOrg((o) => { o.policy.topDecider = topDecider; o.capabilityHolders.set("payroll.manage", ["u-fin"]); });
    const s = simulate(org, graphOf(sentence), request({ requestType, subjectEmployeeId: `e-${who}`, initiatorUserId: `u-${who}` }));
    return s.stages.map((x) => (x.kind === "ASSIGN" ? (x.officers[0]!.userId ?? x.officers[0]!.capabilityCode) : x.kind));
  };
  it("holds the General Manager's own leave until someone is chosen to decide it", () => {
    expect(route("gm", null)).toEqual(["HOLD", "HOLD"]);
    expect(route("gm", "u-ext")).toEqual(["PASS_OVER", "u-ext"]);
    expect(route("gm", "MANAGERS")).toEqual(["PASS_OVER", "leave.manage"]);
  });
  it("never lets the person at the top decide for themselves, and changes nobody else", () => {
    expect(route("gm", "u-gm")).toEqual(["HOLD", "HOLD"]);
    expect(route("ao1", "u-ext")).toEqual(["u-sup", "u-gm"]);
  });
  it("sends expenses from the top to payroll, as before", () => {
    expect(route("gm", null, { ...vacation, steps: [{ key: null, verb: "APPROVE", who: { kind: "SUPERVISOR" }, moveOnDays: null }] }, "expense.claim")).toEqual(["payroll.manage"]);
  });
  it("finds the senior manager from the line", () => {
    const senior: Sentence = { ...vacation, steps: [{ key: null, verb: "APPROVE", who: { kind: "SENIOR" }, moveOnDays: null }] };
    expect(route("ao1", null, senior)).toEqual(["u-fin"]);
    expect(route("clerk", null, senior)).toEqual(["u-adm"]);
    expect(route("fin", null, senior)).toEqual(["u-gm"]);
  });
});
