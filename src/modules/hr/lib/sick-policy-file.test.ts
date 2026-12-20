import { describe, expect, it } from "vitest";

import { checkSickPolicyVersion, type SickPolicyVersionDraft } from "@/src/modules/hr/lib/sick-policy";
import {
  buildSickPolicyFile,
  parseSickPolicyFile,
  sickPolicyFileMissing,
  sickPolicyFileName,
  sickPolicyFileToDraft,
  type SickPolicyFileLookups,
} from "@/src/modules/hr/lib/sick-policy-file";
import { SICK_POLICY_TEMPLATES } from "@/src/modules/hr/lib/sick-policy-templates";

const here: SickPolicyFileLookups = {
  payClasses: [
    { id: "full", name: "Full pay", colour: "#16a34a", payPercent: 100, nisSupported: false, topUpToPercent: null, countsAsService: true },
    { id: "half", name: "Half pay", colour: "#d97706", payPercent: 50, nisSupported: false, topUpToPercent: null, countsAsService: true },
  ],
  documentKinds: [{ id: "cert", name: "Continuing medical certificate", description: null }],
  departments: [{ id: "d1", name: "Nursing" }],
  jobClassifications: [],
  locations: [],
  agreements: [],
};

const draft: SickPolicyVersionDraft = {
  rank: 2,
  model: "HYBRID",
  counting: "CUMULATIVE",
  windowMonths: 12,
  minimumServiceMonths: 6,
  maxPeriodDays: 90,
  allowedPayClassIds: ["half"],
  officerMayChange: false,
  allowsExceptions: true,
  scopes: [{ kind: "EMPLOYMENT_TYPE", value: "PERMANENT" }, { kind: "DEPARTMENT", value: "d1" }],
  stages: [
    { name: "First", length: 30, unit: "DAYS", dayBasis: "WORKING", payClassId: "full", decisionNeeded: false, reviewEveryDays: 14, documentKindIds: ["cert"] },
    { name: null, length: 2, unit: "MONTHS", dayBasis: "CALENDAR", payClassId: "half", decisionNeeded: true, reviewEveryDays: null, documentKindIds: [] },
  ],
};

function exported() {
  return buildSickPolicyFile({ policy: { name: "Nurses", description: "Ward staff" }, version: draft, lookups: here, exportedAt: "2027-01-01T00:00:00.000Z" });
}

describe("sick leave policy file", () => {
  it("writes names, not ids, and only what the version uses", () => {
    const file = exported();
    expect(file.version.stages.map((stage) => stage.payClass)).toEqual(["Full pay", "Half pay"]);
    expect(file.version.stages[0]!.documentKinds).toEqual(["Continuing medical certificate"]);
    expect(file.version.scopes).toEqual([{ kind: "EMPLOYMENT_TYPE", value: "PERMANENT" }, { kind: "DEPARTMENT", value: "Nursing" }]);
    expect(file.version.allowedPayClasses).toEqual(["Half pay"]);
    expect(file.payClasses.map((row) => row.name)).toEqual(["Full pay", "Half pay"]);
    expect(JSON.stringify(file)).not.toContain('"d1"');
  });

  it("round-trips into the same draft in another organisation", () => {
    const parsed = parseSickPolicyFile(JSON.stringify(exported()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const elsewhere: SickPolicyFileLookups = {
      ...here,
      payClasses: here.payClasses.map((row) => ({ ...row, id: `x-${row.id}`, name: row.name.toUpperCase() })),
      documentKinds: [{ id: "x-cert", name: "continuing medical certificate", description: null }],
      departments: [{ id: "x-d1", name: "nursing" }],
    };
    const { draft: back, notes } = sickPolicyFileToDraft(parsed.file, elsewhere);
    expect(notes).toEqual([]);
    expect(back.stages.map((stage) => stage.payClassId)).toEqual(["x-full", "x-half"]);
    expect(back.stages[0]!.documentKindIds).toEqual(["x-cert"]);
    expect(back.scopes).toEqual([{ kind: "EMPLOYMENT_TYPE", value: "PERMANENT" }, { kind: "DEPARTMENT", value: "x-d1" }]);
    expect({ ...back, stages: back.stages.map((stage) => ({ ...stage, payClassId: "", documentKindIds: [] })), scopes: [], allowedPayClassIds: [] }).toEqual({
      ...draft,
      stages: draft.stages.map((stage) => ({ ...stage, payClassId: "", documentKindIds: [] })),
      scopes: [],
      allowedPayClassIds: [],
    });
  });

  it("lists what is missing, keeps existing rows and says where they differ", () => {
    const parsed = parseSickPolicyFile(JSON.stringify(exported()));
    if (!parsed.ok) throw new Error(parsed.message);
    const missing = sickPolicyFileMissing(parsed.file, { payClasses: [here.payClasses[0]!], documentKinds: [] });
    expect(missing.payClasses.map((row) => row.name)).toEqual(["Half pay"]);
    expect(missing.documentKinds.map((row) => row.name)).toEqual(["Continuing medical certificate"]);
    const { notes } = sickPolicyFileToDraft(parsed.file, { ...here, payClasses: [here.payClasses[0]!, { ...here.payClasses[1]!, payPercent: 60 }], departments: [] });
    expect(notes.join(" ")).toMatch(/"Half pay" pays 60%, the file's 50%; yours is used/);
    expect(notes.join(" ")).toMatch(/No department called "Nursing"/);
  });

  it("refuses files it can't trust, in plain words", () => {
    expect(parseSickPolicyFile("not json")).toMatchObject({ ok: false, message: expect.stringMatching(/couldn't be read/) });
    expect(parseSickPolicyFile(JSON.stringify({ format: "other" }))).toMatchObject({ ok: false });
    expect(parseSickPolicyFile(JSON.stringify({ ...exported(), formatVersion: 99 }))).toMatchObject({ ok: false, message: expect.stringMatching(/newer version/) });
    const file = exported();
    const badStage = { ...file, version: { ...file.version, stages: [{ ...file.version.stages[0]!, payClass: "Gold pay" }] } };
    expect(parseSickPolicyFile(JSON.stringify(badStage))).toMatchObject({ ok: false, message: expect.stringMatching(/"Gold pay"/) });
    const badPay = { ...file, payClasses: [{ ...file.payClasses[0]!, payPercent: 150 }, file.payClasses[1]] };
    expect(parseSickPolicyFile(JSON.stringify(badPay))).toMatchObject({ ok: false, message: expect.stringMatching(/0 to 100/) });
    const badLength = { ...file, version: { ...file.version, stages: [{ ...file.version.stages[0]!, length: 0.3 }] } };
    expect(parseSickPolicyFile(JSON.stringify(badLength))).toMatchObject({ ok: false, message: expect.stringMatching(/length/) });
  });

  it("names the download after the policy and version", () => {
    expect(sickPolicyFileName("Civil Service (template)", 3)).toBe("sick-leave-policy-civil-service-template-v3.json");
  });
});

describe("sick leave policy templates", () => {
  it("are five, each a valid file with every number empty", () => {
    expect(SICK_POLICY_TEMPLATES).toHaveLength(5);
    for (const template of SICK_POLICY_TEMPLATES) {
      const parsed = parseSickPolicyFile(JSON.stringify(template.file));
      expect(parsed.ok, template.key).toBe(true);
      expect(template.file.version.stages.length).toBeGreaterThan(0);
      expect(template.file.version.stages.every((stage) => stage.length == null && stage.reviewEveryDays == null)).toBe(true);
      expect([template.file.version.windowMonths, template.file.version.minimumServiceMonths, template.file.version.maxPeriodDays]).toEqual([null, null, null]);
      expect(template.file.policy.description).toMatch(/shape only/);
    }
  });

  it("can't be activated as they come", () => {
    const lookups: SickPolicyFileLookups = {
      ...here,
      payClasses: [
        ...here.payClasses,
        { id: "none", name: "No pay", colour: null, payPercent: 0, nisSupported: false, topUpToPercent: null, countsAsService: true },
        { id: "nis", name: "NIS + top-up to full pay", colour: null, payPercent: 0, nisSupported: true, topUpToPercent: 100, countsAsService: true },
      ],
    };
    const active = new Set(lookups.payClasses.map((row) => row.id));
    for (const template of SICK_POLICY_TEMPLATES) {
      const { draft: fromTemplate } = sickPolicyFileToDraft(template.file, lookups);
      expect(fromTemplate.stages.every((stage) => active.has(stage.payClassId)), template.key).toBe(true);
      expect(checkSickPolicyVersion(fromTemplate, active).join(" "), template.key).toMatch(/give a length above 0/);
    }
  });
});
