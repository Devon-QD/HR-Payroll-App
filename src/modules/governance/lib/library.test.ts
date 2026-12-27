import { describe, expect, it } from "vitest";

import { DEFAULT_CONTEXTS, leaveTypeContexts } from "./contexts";
import { d, makeOrg, rule, stage, TODAY } from "./fixture";
import { linearGraph, validateGraph } from "./graph";
import { STARTERS } from "./graph-edit";
import { copyName, filedUnder, inLibrary, kindRows, shownVersion, statesOf, waysBack } from "./library";

const org = (rules: ReturnType<typeof rule>[] = []) => makeOrg((o) => {
  for (const c of DEFAULT_CONTEXTS) o.contexts.set(c.code, c);
  for (const c of leaveTypeContexts([{ id: "mat", name: "Maternity leave", category: "OTHER", isActive: true }, { id: "old", name: "Old leave", category: "OTHER", isActive: false }])) o.contexts.set(c.code, c);
  o.rules.push(...rules);
});
const use = (contextCode: string, templateId: string, over: Partial<ReturnType<typeof rule>> = {}) => rule({ kind: "WORKFLOW", contextCode, scopeType: "ORGANIZATION", templateId, effectiveFrom: d("2026-01-01"), ...over });

describe("the workflow library", () => {
  it("files a workflow by what it is used for, and by its own category until then", () => {
    const { contexts } = org();
    expect(filedUnder(contexts, "appraisal", [])).toEqual(["appraisal"]);
    expect(filedUnder(contexts, "something older", [])).toEqual(["other"]);
    expect(filedUnder(contexts, "leave", ["inventory.request"])).toEqual(["other"]);
    expect(filedUnder(contexts, "other", ["inventory.request", "leave.type.mat", "leave.sick"])).toEqual(["leave", "other"]);
  });

  it("says which workflow each kind of request uses, and why", () => {
    const rows = kindRows(org([use("leave", "all"), use("leave.vacation", "vac"), use("leave.vacation", "clerks", { scopeType: "DEPARTMENT", scopeId: "accounts" }), use("leave.return", "back")]), TODAY);
    const row = (code: string) => rows.find((r) => r.code === code);
    expect(row("leave.vacation")).toMatchObject({ templateId: "vac", note: null, exceptions: 1, category: "leave" });
    expect(row("leave.type.mat")).toMatchObject({ templateId: "all", note: "Follows All leave", exceptions: 0 });
    // A return uses only a workflow of its own; a cancellation has none, whatever "all leave" says.
    expect(row("leave.return")).toMatchObject({ templateId: "back", note: null });
    expect(row("leave.cancellation")).toMatchObject({ templateId: null, note: "Works without one" });
    expect(row("leave.type.old")).toBeUndefined();
  });

  it("does not claim a workflow for requests the engine does not run", () => {
    expect(kindRows(org([use("overtime", "x")]), TODAY).find((r) => r.code === "overtime")).toMatchObject({ templateId: null, note: "Does not run on a workflow yet" });
  });

  it("every kind of appraisal uses the general one until it has its own, but an appeal never does", () => {
    const rows = kindRows(org([use("appraisal", "x"), use("appraisal.probation", "p")]), TODAY);
    const row = (code: string) => rows.find((r) => r.code === code);
    expect(row("appraisal")).toMatchObject({ templateId: "x", note: null, category: "appraisal" });
    expect(row("appraisal.annual")).toMatchObject({ templateId: "x" });
    expect(row("appraisal.probation")).toMatchObject({ templateId: "p" });
    expect(row("appraisal.appeal")).toMatchObject({ templateId: null, note: "No appeals until it has one" });
  });

  it("names a rule that disagrees, one that has not started, and one for some people only", () => {
    const vacation = (rules: ReturnType<typeof rule>[]) => kindRows(org(rules), TODAY).find((r) => r.code === "leave.vacation");
    expect(vacation([use("leave", "a"), use("leave", "b")])).toMatchObject({ templateId: null, note: "Two rules disagree. End one of them" });
    expect(vacation([use("leave", "a", { effectiveFrom: d("2027-06-01") })])).toMatchObject({ templateId: null, note: "No workflow" });
    expect(vacation([use("leave", "a", { scopeType: "EMPLOYEE", scopeId: "e-ao1" })])).toMatchObject({ templateId: null, note: "Only for some people", exceptions: 1 });
  });

  it("finds workflows by state and by words", () => {
    const w = (name: string, over: object = {}) => ({ name, description: null, uses: [] as string[], archived: null as string | null, published: false, hasDraft: false, submitted: false, ...over });
    const rows = [w("Live one", { published: true, uses: ["Sick leave: everyone"] }), w("Both", { published: true, hasDraft: true }), w("New", { hasDraft: true }), w("Old", { archived: "yes", published: true, hasDraft: true })];
    const names = (...a: [Parameters<typeof inLibrary>[1], string?]) => inLibrary(rows, ...a).map((r) => r.name);
    expect(names("current")).toEqual(["Live one", "Both", "New"]);
    expect(names("PUBLISHED")).toEqual(["Live one", "Both"]);
    expect(names("DRAFT")).toEqual(["Both", "New"]);
    expect(names("ARCHIVED")).toEqual(["Old"]);
    expect(names("current", " sick  LEAVE ")).toEqual(["Live one"]);
    expect(statesOf(w("Discarded"))).toEqual(["DRAFT"]);
  });

  it("shows the version being worked on, and numbers copies", () => {
    expect(shownVersion([{ status: "DISCARDED" }, { status: "ACTIVE" }, { status: "SUPERSEDED" }])).toEqual({ status: "ACTIVE" });
    expect(shownVersion([{ status: "DRAFT" }, { status: "ACTIVE" }])).toEqual({ status: "DRAFT" });
    expect(copyName("Sick", ["Sick"])).toBe("Copy of Sick");
    expect(copyName("Sick", ["copy of sick", "Copy of Sick (2)"])).toBe("Copy of Sick (3)");
    expect(copyName("x".repeat(120), [`Copy of ${"x".repeat(112)}`])).toHaveLength(120);
  });

  it("draws a way back only to a stage that is still there", () => {
    expect(waysBack(linearGraph([stage({ key: "a" }), stage({ key: "b", sendBackTo: ["a", "gone"] })]))).toEqual([{ from: "b", to: "a" }]);
  });

  it("offers only starting points that can be published", () => {
    for (const s of STARTERS) expect(validateGraph(s.graph()).filter((i) => i.level === "error"), s.name).toEqual([]);
  });
});
