import { describe, expect, it } from "vitest";

import { ACTION_BUTTON, forReader, nextStepLine, parseQuiz, scoreQuiz, standingOf, statementFor, stepsFor, type Acknowledgement, type Ask } from "./policy-modes";

const today = "2026-12-13";
const ask = (over: Partial<Ask> = {}): Ask => ({ sinceVersion: 1, countsFrom: null, due: null, required: true, ...over });
const did = (over: Partial<Acknowledgement> = {}): Acknowledgement => ({ version: 1, signedAt: new Date("2026-06-01"), returnedAt: null, verifyBy: null, verifiedAt: null, ...over });
const at = (asks: Ask[], done: Acknowledgement[] = [], mode: "SIGN" | "INFO" = "SIGN") => standingOf({ mode, asks, done, today });

describe("where someone stands on a policy", () => {
  it("asks nothing of people who are not asked, or for information", () => {
    expect(at([])).toBeNull();
    expect(at([ask({ due: "2026-01-01" })], [], "INFO")).toBeNull();
  });
  it("is waiting, then overdue, then done", () => {
    expect(at([ask({ due: today })])).toMatchObject({ state: "waiting", due: today });
    expect(at([ask({ due: "2026-12-12" })])?.state).toBe("overdue");
    expect(at([ask({ due: "2026-12-12" })], [did()])?.state).toBe("signed");
  });
  it("asks again for a newer version, and keeps what was done when no longer asked", () => {
    expect(at([ask({ sinceVersion: 2 })], [did()])?.state).toBe("waiting");
    expect(at([], [did()])?.state).toBe("signed");
  });
  it("a yearly campaign needs a new one; an ordinary one accepts the old", () => {
    expect(at([ask(), ask()], [did()])?.state).toBe("signed");
    const yearly = ask({ countsFrom: new Date("2026-12-01"), due: "2026-12-31" });
    expect(at([ask({ due: "2026-07-01" }), yearly], [did()])).toMatchObject({ state: "waiting", due: "2026-12-31" });
    expect(at([yearly], [did(), did({ signedAt: new Date("2026-12-02") })])?.state).toBe("signed");
  });
  it("is not done until checked, and not at all when sent back", () => {
    expect(at([ask()], [did({ verifyBy: "HR" })])?.state).toBe("checking");
    expect(at([ask()], [did({ verifyBy: "HR", verifiedAt: new Date() })])?.state).toBe("signed");
    expect(at([ask()], [did({ verifyBy: "HR", returnedAt: new Date() })])?.state).toBe("waiting");
  });
  it("never makes an optional policy overdue, unless HR asks for it", () => {
    expect(at([ask({ required: false, due: "2020-01-01" })])).toEqual({ state: "waiting", due: null, optional: true });
    expect(at([ask({ required: false }), ask({ due: "2026-12-01" })])).toMatchObject({ state: "overdue", optional: false });
  });
});

describe("questions", () => {
  const good = [{ text: "Who do you tell?", options: ["Nobody", "HR"], answer: 1 }];
  it("says what is wrong with them", () => {
    expect(parseQuiz([])).toMatchObject({ ok: false });
    expect(parseQuiz([{ ...good[0], text: " " }])).toMatchObject({ message: "Question 1 is empty." });
    expect(parseQuiz([{ ...good[0], options: ["HR", "hr"] }])).toMatchObject({ message: "Question 1 has the same answer twice." });
    expect(parseQuiz([{ ...good[0], answer: 4 }])).toMatchObject({ message: "Mark the right answer for question 1." });
    expect(parseQuiz(good)).toEqual({ ok: true, questions: good });
  });
  it("never sends the answer to the reader", () => {
    expect(JSON.stringify(forReader(good))).not.toContain("answer");
    expect(scoreQuiz(good, [1])).toBe(1);
    expect(scoreQuiz(good, [null])).toBe(0);
  });
});

it("says only what each way of doing it can claim", () => {
  expect(statementFor("READ", "Dress code", 2)).toBe("I have read Dress code (version 2).");
  expect(statementFor("READ", "Dress code", 2)).not.toContain("understood");
  expect(statementFor("ACKNOWLEDGE", "Dress code", 2)).toContain("read and understood");
});

describe("what the reader is told to do", () => {
  it("lists every step for each mode, ending on the button they press", () => {
    expect(stepsFor("SIGN")).toEqual(["Read the policy.", "Tick that you agree to follow it.", "Type your full name and press Sign."]);
    expect(stepsFor("READ")).toHaveLength(2);
    expect(stepsFor("INFO")).toEqual(["Read the policy. Nothing else is asked of you."]);
    for (const mode of ["SIGN", "ACKNOWLEDGE", "CONFIRM", "READ", "QUIZ"] as const) expect(stepsFor(mode).at(-1)).toContain(ACTION_BUTTON[mode].replace(/^I have read it$/, "“I have read it”"));
  });
  it("says how many questions must be right, and who checks", () => {
    expect(stepsFor("QUIZ", { questions: 5, passMark: 4 })[1]).toBe("Answer the 5 questions under it. You need 4 of 5 right, and you can try again.");
    expect(stepsFor("QUIZ", { questions: 1, passMark: null })[1]).toContain("the question under it. You need 1 of 1");
    expect(stepsFor("VERIFY", { verifyBy: "HR" }).at(-1)).toBe("HR then confirms it with you.");
    expect(stepsFor("VERIFY").at(-1)).toBe("Your manager then confirms it with you.");
  });
  it("gives one sentence for notices", () => {
    expect(nextStepLine("SIGN")).toBe("Read it, then sign it by typing your name.");
    expect(nextStepLine("INFO")).toBe("Nothing is asked of you.");
  });
});
