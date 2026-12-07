import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { resolveCapture } from "./capture";
import { buildCatalog, type CustomFieldDefinition } from "./catalog";
import { conditionHolds } from "./conditions";
import { OPERATING_MODELS, parseConfigDocument } from "./config-document";
import { inputValueOf, parseFieldInput, sameStoredValue } from "./field-values";
import { computeMilestones, nextMilestone } from "./milestones";
import { resolveRegisterColumns } from "./register-columns";
import { resolveOverviewSections, resolveQuickFacts, type DisplayContext } from "./resolve-display";
import { buildTemplate, builtInConfiguration, CLASSIC_VIEW } from "./templates";
import { classifyChanges, newlyRequiredFields, validateConfigDocument, type ModelInfo } from "./validate-document";

const SYSTEM_MODELS: ModelInfo[] = [
  { code: "FIXED_TERM", name: "Fixed-term", recordKind: "CONTRACT", isActive: true },
  { code: "PERMANENT", name: "Permanent", recordKind: "CONTRACT", isActive: true },
  { code: "TEMPORARY", name: "Temporary", recordKind: "CONTRACT", isActive: true },
  { code: "ACTING", name: "Acting", recordKind: "CONCURRENT", isActive: true },
  { code: "INDEFINITE", name: "Indefinite", recordKind: "CONTRACT", isActive: true },
  { code: "OTHER_CONTRACT", name: "Other", recordKind: "CONTRACT", isActive: true },
  { code: "CUSTOM", name: "Custom", recordKind: "CONTRACT", isActive: true },
];

function def(key: string, fieldType: CustomFieldDefinition["fieldType"], extra: Partial<CustomFieldDefinition> = {}): CustomFieldDefinition {
  return {
    id: `id_${key}_000000`,
    key,
    label: key === "personnel_file_ref" ? "Personnel file reference" : key === "establishment_ref" ? "Establishment reference" : key.replaceAll("_", " "),
    description: null,
    helpText: null,
    fieldType,
    options: [],
    validation: {},
    defaultValue: null,
    defaultSection: "admin_refs",
    accessLevel: "ALL",
    reportable: true,
    filterable: false,
    isLibrary: true,
    isActive: true,
    ...extra,
  };
}

/** Keys seeded by the migration's reference library. */
function migrationLibraryKeys(): string[] {
  const sql = readFileSync(
    join(process.cwd(), "prisma/migrations/20261226090000_employment_configuration/migration.sql"),
    "utf8",
  );
  const block = sql.slice(sql.indexOf("2. Reference-library fields"), sql.indexOf("3. One employment record"));
  return [...block.matchAll(/\('([a-z_]+)', '/g)].map((match) => match[1]);
}

const LIBRARY = migrationLibraryKeys().map((key) =>
  def(key, key.endsWith("_date") ? "DATE" : "TEXT"),
);

const HR_ACCESS = { remuneration: true, hr: true };

describe("migration library", () => {
  it("seeds the reference fields the templates use", () => {
    expect(LIBRARY.map((field) => field.key)).toEqual(
      expect.arrayContaining(["personnel_file_ref", "board_approval_ref", "salary_scale", "incremental_point", "next_increment_date", "scheduled_retirement_date"]),
    );
  });

  it("maps fixed-term and temporary contracts with end dates without review, and flags the rest", () => {
    const sql = readFileSync(
      join(process.cwd(), "prisma/migrations/20261226090000_employment_configuration/migration.sql"),
      "utf8",
    );
    expect(sql).toMatch(/WHEN c\."contractType"::text IN \('FIXED_TERM', 'TEMPORARY'\) AND c\."endDate" IS NOT NULL THEN false/);
    // Additive only: no UPDATE or DELETE statement touches existing tables.
    expect(sql).not.toMatch(/^\s*(UPDATE|DELETE)\b/im);
  });
});

describe("templates", () => {
  for (const operatingModel of OPERATING_MODELS.map((model) => model.key)) {
    it(`${operatingModel} template validates without errors`, () => {
      const document = buildTemplate(operatingModel);
      const catalog = buildCatalog(document, LIBRARY);
      const errors = validateConfigDocument(document, SYSTEM_MODELS, catalog).filter((issue) => issue.level === "error");
      expect(errors).toEqual([]);
    });
  }

  it("built-in configuration is the State Enterprise (TURHC) template with the classic register", () => {
    const document = builtInConfiguration();
    expect(document.operatingModel).toBe("STATE_ENTERPRISE");
    expect(document.identification.mode).toBe("AUTOMATIC");
    expect(document.register.defaultViewId).toBe(CLASSIC_VIEW.id);
    expect(document.register.views[0].columns.map((column) => column.field)).toEqual([
      "employee_with_position",
      "contract_reference",
      "end_date_with_probation",
      "nearing_end",
      "net_gratuity",
    ]);
  });

  it("permanent appointments hide expiration, gratuity and contract number", () => {
    const layout = buildTemplate("PUBLIC_SERVICE").models.PERMANENT;
    expect(layout.capture.end_date.visibility).toBe("HIDDEN");
    expect(layout.capture.gratuity_eligible.visibility).toBe("HIDDEN");
    expect(layout.capture.official_contract_number.visibility).toBe("HIDDEN");
    const overviewFields = layout.overview.flatMap((section) => section.rows.flatMap((row) => row.cells.map((cell) => cell.field)));
    expect(overviewFields).not.toContain("gratuity");
    expect(overviewFields).not.toContain("remaining_period");
    expect(overviewFields).not.toContain("end_date");
  });

  it("parsing a stored document round-trips and drops junk", () => {
    const template = buildTemplate("PUBLIC_SERVICE");
    const parsed = parseConfigDocument(JSON.parse(JSON.stringify(template)), builtInConfiguration());
    expect(parsed).toEqual(template);
    const junk = parseConfigDocument({ operatingModel: "NOPE", models: { X: { capture: { a: { visibility: "SOMETIMES" } }, overview: [{ key: "not_a_section" }] } } }, template);
    expect(junk.operatingModel).toBe("PUBLIC_SERVICE");
    expect(junk.models.X.capture).toEqual({});
    expect(junk.models.X.overview).toEqual([]);
  });
});

describe("conditions", () => {
  it("evaluates by stable key", () => {
    expect(conditionHolds({ field: "salary_scale", op: "isSet" }, { salary_scale: "PS-12" })).toBe(true);
    expect(conditionHolds({ field: "salary_scale", op: "isSet" }, { salary_scale: "  " })).toBe(false);
    expect(conditionHolds({ field: "gratuity_eligible", op: "isTrue" }, { gratuity_eligible: true })).toBe(true);
    expect(conditionHolds({ field: "grade", op: "in", value: ["A", "B"] }, { grade: "B" })).toBe(true);
    expect(conditionHolds({ field: "tags", op: "equals", value: "x" }, { tags: ["y", "x"] })).toBe(true);
    expect(conditionHolds({ field: "grade", op: "notEquals", value: "A" }, { grade: "A" })).toBe(false);
  });
});

describe("capture", () => {
  const document = buildTemplate("PUBLIC_SERVICE");
  const cabinet = def("cabinet_minute_ref", "TEXT", { isLibrary: false });
  const catalog = buildCatalog(document, [...LIBRARY, cabinet]);

  it("keeps protected fields required whatever the layout says", () => {
    const layout = structuredClone(document.models.PERMANENT);
    layout.capture.start_date = { visibility: "HIDDEN" };
    const capture = resolveCapture({ layout, catalog, recordKind: "CONTRACT", values: {}, access: HR_ACCESS });
    expect(capture.get("start_date")).toMatchObject({ visible: true, required: true });
    expect(capture.get("base_salary")).toMatchObject({ visible: true, required: true });
  });

  it("applies show-when conditions", () => {
    const layout = document.models.PERMANENT;
    const without = resolveCapture({ layout, catalog, recordKind: "CONTRACT", values: {}, access: HR_ACCESS });
    const withScale = resolveCapture({ layout, catalog, recordKind: "CONTRACT", values: { salary_scale: "PS 12" }, access: HR_ACCESS });
    expect(without.get("incremental_point")?.visible).toBe(false);
    expect(withScale.get("incremental_point")?.visible).toBe(true);
  });

  it("a custom field can be required for one model and optional for another", () => {
    const next = structuredClone(document);
    next.models.PERMANENT.capture.cabinet_minute_ref = { visibility: "REQUIRED" };
    next.models.FIXED_TERM.capture.cabinet_minute_ref = { visibility: "OPTIONAL" };
    const permanent = resolveCapture({ layout: next.models.PERMANENT, catalog, recordKind: "CONTRACT", values: {}, access: HR_ACCESS });
    const fixed = resolveCapture({ layout: next.models.FIXED_TERM, catalog, recordKind: "CONTRACT", values: {}, access: HR_ACCESS });
    const temporary = resolveCapture({ layout: next.models.TEMPORARY, catalog, recordKind: "CONTRACT", values: {}, access: HR_ACCESS });
    expect(permanent.get("cabinet_minute_ref")).toMatchObject({ visible: true, required: true });
    expect(fixed.get("cabinet_minute_ref")).toMatchObject({ visible: true, required: false });
    expect(temporary.get("cabinet_minute_ref")).toMatchObject({ visible: false, required: false });
  });

  it("never asks a user to capture a field they may not read", () => {
    const capture = resolveCapture({
      layout: document.models.ACTING,
      catalog,
      recordKind: "CONCURRENT",
      values: {},
      access: { remuneration: false, hr: true },
    });
    expect(capture.get("acting_allowance")?.visible).toBe(false);
  });
});

describe("field values", () => {
  const today = "2026-12-06";
  it("parses and validates typed input", () => {
    expect(parseFieldInput(def("n", "INTEGER"), ["12"], today)).toMatchObject({ ok: true, value: { valueNumber: "12" } });
    expect(parseFieldInput(def("n", "INTEGER"), ["1.5"], today).ok).toBe(false);
    expect(parseFieldInput(def("p", "PERCENTAGE"), ["101"], today).ok).toBe(false);
    expect(parseFieldInput(def("c", "CURRENCY"), ["1,250.50"], today)).toMatchObject({ ok: true, value: { valueNumber: "1250.50" } });
    expect(parseFieldInput(def("d", "DATE"), ["2026-02-30"], today).ok).toBe(false);
    expect(parseFieldInput(def("d", "DATE", { validation: { dateWindow: "past" } }), ["2027-01-01"], today).ok).toBe(false);
    expect(parseFieldInput(def("u", "URL"), ["javascript:alert(1)"], today).ok).toBe(false);
    expect(parseFieldInput(def("t", "TEXT", { validation: { format: "DIGITS" } }), ["12a"], today).ok).toBe(false);
    expect(parseFieldInput(def("t", "TEXT"), ["  "], today)).toEqual({ ok: true, value: null });
  });

  it("keeps option order for multi-select and rejects unknown options", () => {
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }, { value: "c", label: "C" }];
    expect(parseFieldInput(def("m", "MULTI_SELECT", { options }), ["c", "a"], today)).toMatchObject({ ok: true, value: { valueList: ["a", "c"] } });
    expect(parseFieldInput(def("m", "MULTI_SELECT", { options }), ["z"], today).ok).toBe(false);
    expect(parseFieldInput(def("s", "SELECT", { options }), ["b"], today)).toMatchObject({ ok: true, value: { valueText: "b" } });
  });

  it("round-trips values for the form and compares numerically", () => {
    const parsed = parseFieldInput(def("b", "BOOLEAN"), ["false"], today);
    expect(parsed.ok && inputValueOf(def("b", "BOOLEAN"), parsed.value)).toBe("false");
    const a = parseFieldInput(def("n", "DECIMAL"), ["1.50"], today);
    const b = parseFieldInput(def("n", "DECIMAL"), ["1.5"], today);
    expect(a.ok && b.ok && sameStoredValue(a.value, b.value)).toBe(true);
  });
});

describe("milestones", () => {
  const settings = buildTemplate("STATE_ENTERPRISE").milestones;
  const base = {
    recordKind: "CONTRACT" as const,
    modelCode: "FIXED_TERM",
    hasEndDate: true,
    legacyContractType: "FIXED_TERM",
    status: "ACTIVE",
    isCurrent: true,
    endDate: null as string | null,
    probationEndDate: null as string | null,
    hasContinuation: false,
  };

  it("never invents an expiration for an open-ended appointment", () => {
    const list = computeMilestones({ ...base, modelCode: "PERMANENT", hasEndDate: false }, settings, "2026-12-06");
    expect(list).toEqual([]);
    expect(nextMilestone(list, settings)).toBeNull();
  });

  it("states: due soon, overdue, completed when renewed", () => {
    const due = computeMilestones({ ...base, endDate: "2026-12-20" }, settings, "2026-12-06");
    expect(due.find((m) => m.kind === "CONTRACT_EXPIRY")?.state).toBe("DUE_SOON");
    const overdue = computeMilestones({ ...base, endDate: "2026-12-01" }, settings, "2026-12-06");
    expect(overdue.find((m) => m.kind === "CONTRACT_EXPIRY")?.state).toBe("OVERDUE");
    const renewed = computeMilestones({ ...base, endDate: "2026-12-01", hasContinuation: true }, settings, "2026-12-06");
    expect(renewed.find((m) => m.kind === "CONTRACT_EXPIRY")).toMatchObject({ state: "COMPLETED", detail: "Renewed" });
  });

  it("a past probation end is not a confirmation", () => {
    const list = computeMilestones({ ...base, probationEndDate: "2026-12-01" }, settings, "2026-12-06");
    const probation = list.find((m) => m.kind === "PROBATION_END");
    expect(probation?.state).toBe("OVERDUE");
    expect(probation?.detail).toMatch(/confirmation not recorded/);
    const later = computeMilestones({ ...base, probationEndDate: "2026-01-01" }, settings, "2026-12-06");
    expect(later.find((m) => m.kind === "PROBATION_END")?.state).toBe("PASSED");
  });

  it("acting and temporary expirations are labelled as such; increments come from the recorded date", () => {
    const acting = computeMilestones({ ...base, recordKind: "CONCURRENT", modelCode: "ACTING", endDate: "2027-03-01" }, settings, "2026-12-06");
    expect(acting[0].kind).toBe("ACTING_EXPIRY");
    const temporary = computeMilestones({ ...base, modelCode: "TEMPORARY", endDate: "2027-03-01" }, settings, "2026-12-06");
    expect(temporary.some((m) => m.kind === "TEMPORARY_EXPIRY")).toBe(true);
    const increment = computeMilestones({ ...base, modelCode: "PERMANENT", hasEndDate: false, nextIncrementDate: "2026-12-15" }, settings, "2026-12-06");
    expect(nextMilestone(increment, settings)?.kind).toBe("SALARY_INCREMENT");
  });
});

describe("display resolution", () => {
  const document = buildTemplate("PUBLIC_SERVICE");
  const catalog = buildCatalog(document, LIBRARY);

  function context(overrides: Partial<DisplayContext> = {}): DisplayContext {
    return {
      layout: document.models.PERMANENT,
      catalog,
      recordKind: "CONTRACT",
      access: HR_ACCESS,
      conditionValues: {},
      displayValues: {
        employment_model: "Permanent appointment",
        job_title: "Senior Clerk",
        start_date: "1 Jan 2020",
        base_salary: "TTD 9,000.00",
        personnel_file_ref: "PF-0912",
      },
      widgetsWithContent: new Set(["leave_entitlement"]),
      emptyFieldDisplay: "NOT_RECORDED",
      ...overrides,
    };
  }

  it("lays permanent appointments out in rows without expiry or gratuity", () => {
    const sections = resolveOverviewSections(context());
    expect(sections[0].label).toBe("Appointment particulars");
    expect(sections[0].rows[0].cells.map((cell) => cell.label)).toEqual(["Appointment type", "Office held", "Establishment reference"]);
    expect(sections[0].rows[0].cells[2]).toMatchObject({ isEmpty: true, text: "Not recorded" });
    expect(sections.map((section) => section.key)).not.toContain("gratuity");
    expect(sections.map((section) => section.key)).toContain("leave");
    // Sections that would only show placeholders are dropped.
    expect(sections.map((section) => section.key)).not.toContain("additional");
  });

  it("hides incremental point until a salary scale is recorded", () => {
    const without = resolveOverviewSections(context({ displayValues: { ...context().displayValues, incremental_point: "4" } }));
    expect(without.flatMap((s) => s.rows.flatMap((r) => r.cells.map((c) => c.field)))).not.toContain("incremental_point");
    const withScale = resolveOverviewSections(
      context({ conditionValues: { salary_scale: "PS 12" }, displayValues: { ...context().displayValues, salary_scale: "PS 12", incremental_point: "4" } }),
    );
    expect(withScale.flatMap((s) => s.rows.flatMap((r) => r.cells.map((c) => c.field)))).toContain("incremental_point");
  });

  it("drops restricted fields for users without remuneration access", () => {
    const facts = resolveQuickFacts(context({ access: { remuneration: false, hr: false } }));
    expect(facts.flatMap((group) => group.facts.map((fact) => fact.field))).not.toContain("base_salary");
    const sections = resolveOverviewSections(context({ access: { remuneration: false, hr: false } }));
    expect(sections.flatMap((s) => s.rows.flatMap((r) => r.cells.map((c) => c.field)))).not.toContain("base_salary");
  });

  it("Quick Facts are configured independently of the overview", () => {
    const layout = structuredClone(document.models.PERMANENT);
    layout.quickFacts = [{ key: "facts", fields: [{ field: "personnel_file_ref" }] }];
    const facts = resolveQuickFacts(context({ layout }));
    expect(facts).toEqual([{ key: "facts", label: "Quick facts", facts: [{ field: "personnel_file_ref", label: "Personnel file reference", text: "PF-0912", isEmpty: false }] }]);
    // The overview is unchanged.
    expect(resolveOverviewSections(context({ layout }))[0].rows.length).toBe(resolveOverviewSections(context())[0].rows.length);
  });

  it("register views never expose restricted columns", () => {
    const view = buildTemplate("STATE_ENTERPRISE").register.views[0];
    const restricted = resolveRegisterColumns(view, catalog, { remuneration: false, hr: false });
    expect(restricted.map((column) => column.field)).not.toContain("net_gratuity");
    expect(resolveRegisterColumns(view, catalog, HR_ACCESS).map((column) => column.field)).toContain("net_gratuity");
  });
});

describe("change classification", () => {
  it("separates presentation from behaviour", () => {
    const before = buildTemplate("STATE_ENTERPRISE");
    const relabel = structuredClone(before);
    relabel.fieldLabels.job_title = "Office held";
    expect(classifyChanges(before, relabel).changeClass).toBe("PRESENTATION");

    const hide = structuredClone(before);
    hide.models.FIXED_TERM.capture.personnel_file_ref = { visibility: "HIDDEN" };
    expect(classifyChanges(before, hide).changeClass).toBe("PRESENTATION");

    const require = structuredClone(before);
    require.models.FIXED_TERM.capture.personnel_file_ref = { visibility: "REQUIRED" };
    expect(classifyChanges(before, require).changeClass).toBe("BEHAVIOUR");
    expect(newlyRequiredFields(before, require)).toEqual([{ modelCode: "FIXED_TERM", field: "personnel_file_ref" }]);

    expect(classifyChanges(before, structuredClone(before)).changeClass).toBe("NONE");
  });

  it("rejects relaxing a protected field and duplicate placements", () => {
    const document = buildTemplate("STATE_ENTERPRISE");
    document.models.FIXED_TERM.capture.base_salary = { visibility: "OPTIONAL" };
    document.models.FIXED_TERM.overview[0].rows.push({ cells: [{ field: "job_title" }] });
    const errors = validateConfigDocument(document, SYSTEM_MODELS, buildCatalog(document, LIBRARY))
      .filter((issue) => issue.level === "error")
      .map((issue) => issue.message);
    expect(errors.some((message) => message.includes("protected"))).toBe(true);
    expect(errors.some((message) => message.includes("more than once"))).toBe(true);
  });
});

describe("contract overview order (owner's layout, Dec 2026)", () => {
  it("puts the administrative references in the first card, then allowances, leave and gratuity", () => {
    for (const operatingModel of ["STATE_ENTERPRISE", "PUBLIC_SERVICE"] as const) {
      const document = buildTemplate(operatingModel);
      for (const [code, layout] of Object.entries(document.models)) {
        const keys = layout.overview.map((section) => section.key);
        expect(keys, code).not.toContain("admin_refs");
        const present = ["allowances", "leave", "gratuity"].filter((key) => keys.includes(key));
        expect(present.map((key) => keys.indexOf(key)), code).toEqual(present.map((_, i) => i + 1));
      }
      const fixed = document.models.FIXED_TERM.overview[0];
      const fields = fixed.rows.flatMap((row) => row.cells.map((cell) => cell.field));
      expect(fields).toContain("internal_reference");
      expect(fields).toContain("personnel_file_ref");
    }
  });
});
