import { describe, expect, it } from "vitest";

import {
  checkSickPolicyVersion,
  describeSickStage,
  enumLabel,
  exampleStageSplit,
  resolveSickPolicy,
  sameRankOverlaps,
  scopeCovers,
  versionsInForce,
  type SickPolicyPerson,
  type SickPolicyVersionDraft,
  type SickPolicyVersionForCover,
} from "@/src/modules/hr/lib/sick-policy";

const person = (partial: Partial<SickPolicyPerson> = {}): SickPolicyPerson => ({
  employeeId: "e1",
  name: "Ann Lee",
  employmentType: "PERMANENT",
  contractType: "PERMANENT",
  departmentId: "finance",
  jobClassificationId: null,
  locationId: "hq",
  collectiveAgreementId: null,
  ...partial,
});

const version = (partial: Partial<SickPolicyVersionForCover>): SickPolicyVersionForCover => ({
  versionId: "v1",
  policyId: "p1",
  policyName: "General",
  version: 1,
  rank: 0,
  effectiveFrom: "2027-01-01",
  scopes: [],
  ...partial,
});

describe("who a policy covers", () => {
  it("covers everyone with no scopes", () => {
    expect(scopeCovers([], person())).toBe(true);
  });

  it("matches any value within a kind and every kind across kinds", () => {
    const scopes = [
      { kind: "DEPARTMENT" as const, value: "finance" },
      { kind: "DEPARTMENT" as const, value: "it" },
      { kind: "EMPLOYMENT_TYPE" as const, value: "PERMANENT" },
    ];
    expect(scopeCovers(scopes, person())).toBe(true);
    expect(scopeCovers(scopes, person({ departmentId: "it" }))).toBe(true);
    expect(scopeCovers(scopes, person({ departmentId: "sales" }))).toBe(false);
    expect(scopeCovers(scopes, person({ employmentType: "CONTRACT" }))).toBe(false);
  });

  it("does not cover someone missing the field it is scoped by", () => {
    expect(scopeCovers([{ kind: "COLLECTIVE_AGREEMENT", value: "ca1" }], person())).toBe(false);
  });
});

describe("which policy applies", () => {
  const general = version({});
  const finance = version({ versionId: "v2", policyId: "p2", policyName: "Finance", rank: 10, scopes: [{ kind: "DEPARTMENT", value: "finance" }] });

  it("takes the highest rank that covers the person", () => {
    expect(resolveSickPolicy([general, finance], person(), "2027-03-01")?.policyName).toBe("Finance");
    expect(resolveSickPolicy([general, finance], person({ departmentId: "it" }), "2027-03-01")?.policyName).toBe("General");
  });

  it("uses the version in force on the day", () => {
    const v2 = version({ versionId: "v1b", version: 2, effectiveFrom: "2027-06-01" });
    expect(versionsInForce([general, v2], "2027-05-31")[0]?.version).toBe(1);
    expect(versionsInForce([general, v2], "2027-06-01")[0]?.version).toBe(2);
    expect(resolveSickPolicy([v2], person(), "2027-01-01")).toBeNull();
  });
});

describe("same-rank overlap", () => {
  const people = [person(), person({ employeeId: "e2", name: "Bo Diaz", departmentId: "it" })];

  it("names the people two same-rank policies both cover", () => {
    const other = version({ versionId: "o", policyId: "p2", policyName: "Everyone" });
    const candidate = version({ versionId: "c", policyId: "p3", policyName: "Finance", scopes: [{ kind: "DEPARTMENT", value: "finance" }] });
    expect(sameRankOverlaps(candidate, [other], people)).toEqual([{ policyName: "Everyone", version: 1, people: ["Ann Lee"] }]);
  });

  it("allows it with a different rank, or no one in common, or a new version of the same policy", () => {
    const other = version({ versionId: "o", policyId: "p2", policyName: "IT", scopes: [{ kind: "DEPARTMENT", value: "it" }] });
    const finance = version({ versionId: "c", policyId: "p3", scopes: [{ kind: "DEPARTMENT", value: "finance" }] });
    expect(sameRankOverlaps(finance, [other], people)).toEqual([]);
    expect(sameRankOverlaps(version({ versionId: "c", policyId: "p3", rank: 5 }), [other], people)).toEqual([]);
    expect(sameRankOverlaps(version({ versionId: "c2", version: 2 }), [version({})], people)).toEqual([]);
  });

  it("also counts a policy that starts later", () => {
    const later = version({ versionId: "o", policyId: "p2", policyName: "Later", effectiveFrom: "2028-01-01" });
    expect(sameRankOverlaps(version({ versionId: "c", policyId: "p3" }), [later], people)).toHaveLength(1);
  });
});

describe("checking a draft", () => {
  const classes = new Set(["full", "half"]);
  const draft = (partial: Partial<SickPolicyVersionDraft> = {}): SickPolicyVersionDraft => ({
    rank: 0,
    model: "STRUCTURED",
    counting: "CONTINUOUS",
    windowMonths: null,
    minimumServiceMonths: null,
    maxPeriodDays: null,
    allowedPayClassIds: [],
    officerMayChange: true,
    allowsExceptions: true,
    scopes: [],
    stages: [{ name: null, length: 30, unit: "DAYS", dayBasis: "WORKING", payClassId: "full", decisionNeeded: true, reviewEveryDays: null, documentKindIds: [] }],
    ...partial,
  });

  it("passes a clean structured draft", () => {
    expect(checkSickPolicyVersion(draft(), classes)).toEqual([]);
  });

  it("needs stages, a window for counting over a period, and known pay classes", () => {
    expect(checkSickPolicyVersion(draft({ stages: [] }), classes)).toContain("Add at least one stage.");
    expect(checkSickPolicyVersion(draft({ counting: "CUMULATIVE" }), classes)[0]).toMatch(/window in months/);
    const bad = draft({ stages: [{ ...draft().stages[0]!, payClassId: "gone", length: 0 }] });
    expect(checkSickPolicyVersion(bad, classes)).toHaveLength(2);
  });

  it("refuses working days for weeks or months", () => {
    expect(checkSickPolicyVersion(draft({ stages: [{ ...draft().stages[0]!, unit: "MONTHS", length: 3 }] }), classes)[0]).toMatch(/calendar/);
  });

  it("lets an officer-decides policy have no stages", () => {
    expect(checkSickPolicyVersion(draft({ model: "DISCRETIONARY", stages: [], maxPeriodDays: 90, allowedPayClassIds: ["half"] }), classes)).toEqual([]);
    expect(checkSickPolicyVersion(draft({ model: "DISCRETIONARY", stages: [], allowedPayClassIds: ["gone"] }), classes)).toHaveLength(1);
  });
});

describe("plain words and the worked example", () => {
  it("describes a stage", () => {
    const stage = { name: null, length: 30, unit: "DAYS" as const, dayBasis: "WORKING" as const, payClassId: "x", decisionNeeded: true, reviewEveryDays: 14, documentKindIds: [] };
    expect(describeSickStage(stage, "Full pay")).toBe("30 working days at Full pay, needs a decision, reviewed every 14 days");
    expect(describeSickStage({ ...stage, length: 1, unit: "MONTHS", dayBasis: "CALENDAR", decisionNeeded: false, reviewEveryDays: null }, "Half pay")).toBe("1 month at Half pay, starts on its own");
    expect(enumLabel("FIXED_TERM")).toBe("Fixed term");
  });

  it("splits extended days across the stages", () => {
    const split = exampleStageSplit([{ length: 30, unit: "DAYS" }, { length: 1, unit: "MONTHS" }], 75);
    expect([...split]).toEqual([{ stageIndex: 0, days: 30 }, { stageIndex: 1, days: 30 }]);
    expect(split.leftOver).toBe(15);
    expect(exampleStageSplit([{ length: 30, unit: "DAYS" }], 10).leftOver).toBeUndefined();
  });
});
