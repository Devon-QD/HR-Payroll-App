import { describe, expect, it } from "vitest";

import { buildCatalog, type CustomFieldDefinition } from "./catalog";
import type { StoredValue } from "./field-values";
import { fileValueLinks, formatCustomValue, formatDuration } from "./format-value";
import { reconcileEmploymentRecords, type ReconcileRecord } from "./reconcile-records";
import { registerColumnOptions, resolveRegisterColumns } from "./register-columns";
import { resolveOverviewSections, resolveQuickFacts, rowColumns, withUnplacedCustomFields } from "./resolve-display";
import { sampleDisplayContext } from "./sample-record";
import { buildTemplate, CLASSIC_VIEW } from "./templates";

function field(key: string, fieldType: CustomFieldDefinition["fieldType"], extra: Partial<CustomFieldDefinition> = {}): CustomFieldDefinition {
  return {
    id: `id_${key}_000000`,
    key,
    label: key.replaceAll("_", " "),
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
    isLibrary: false,
    isActive: true,
    ...extra,
  };
}

function stored(partial: Partial<StoredValue>): StoredValue {
  return { valueText: null, valueNumber: null, valueDate: null, valueDateTime: null, valueBoolean: null, valueList: [], valueRefId: null, ...partial };
}

const HR = { remuneration: true, hr: true };
const STAFF = { remuneration: false, hr: false };

describe("formatCustomValue", () => {
  it("formats typed values and treats nothing stored as empty", () => {
    expect(formatCustomValue({ fieldType: "TEXT", options: [] }, null)).toBeNull();
    expect(formatCustomValue({ fieldType: "BOOLEAN", options: [] }, stored({ valueBoolean: false }))).toBe("No");
    expect(formatCustomValue({ fieldType: "PERCENTAGE", options: [] }, stored({ valueNumber: "12.5" }))).toBe("12.5%");
    expect(formatCustomValue({ fieldType: "INTEGER", options: [] }, stored({ valueNumber: "12000" }))).toBe("12,000");
  });

  it("shows option labels, not stored codes", () => {
    const options = [{ value: "A", label: "Grade A" }, { value: "B", label: "Grade B" }];
    expect(formatCustomValue({ fieldType: "SELECT", options }, stored({ valueText: "B" }))).toBe("Grade B");
    expect(formatCustomValue({ fieldType: "MULTI_SELECT", options }, stored({ valueList: ["A", "B"] }))).toBe("Grade A, Grade B");
  });

  it("never leaks a reference the viewer cannot resolve", () => {
    const value = stored({ valueRefId: "emp_hidden" });
    expect(formatCustomValue({ fieldType: "EMPLOYEE_REF", options: [] }, value, { references: new Map() })).toBe("Recorded (not available)");
    expect(formatCustomValue({ fieldType: "EMPLOYEE_REF", options: [] }, value, { references: new Map([["emp_hidden", "A. Person"]]) })).toBe("A. Person");
  });
});

describe("formatDuration", () => {
  it("has no duration without an end date (nothing is fabricated)", () => {
    expect(formatDuration("2026-01-01", null)).toBeNull();
  });

  it("counts the end date inclusively", () => {
    expect(formatDuration("2026-01-01", "2026-12-31")).toBe("1 year");
    expect(formatDuration("2026-01-01", "2026-01-10")).toBe("10 days");
  });

  it("rejects an end before the start", () => {
    expect(formatDuration("2026-02-01", "2026-01-01")).toBeNull();
  });
});

describe("custom fields on the overview", () => {
  const document = buildTemplate("STATE_ENTERPRISE");
  const captured = field("union_branch", "TEXT", { defaultSection: "nowhere" });
  const placedInRefs = field("file_box", "TEXT", { defaultSection: "admin_refs" });
  const hidden = field("old_code", "TEXT");
  const catalog = buildCatalog(document, [captured, placedInRefs, hidden]);

  it("places a captured but unplaced custom field so its value is never invisible", () => {
    const layout = structuredClone(document.models.FIXED_TERM);
    layout.capture.union_branch = { visibility: "OPTIONAL" };
    layout.capture.old_code = { visibility: "HIDDEN" };
    const result = withUnplacedCustomFields(layout, catalog);
    const fields = (key: string) => result.overview.find((section) => section.key === key)?.rows.flatMap((row) => row.cells.map((cell) => cell.field)) ?? [];
    expect(fields("additional")).toContain("union_branch");
    expect(result.overview.flatMap((section) => section.rows.flatMap((row) => row.cells.map((cell) => cell.field)))).not.toContain("old_code");
  });

  it("leaves the layout untouched when everything is placed", () => {
    const layout = document.models.FIXED_TERM;
    expect(withUnplacedCustomFields(layout, catalog)).toBe(layout);
  });

  it("caps a row at four columns", () => {
    expect(rowColumns({ cells: [] })).toBe(1);
    const cell = { field: "x", label: "x", kind: "value" as const, text: null, isEmpty: true, multiline: false };
    expect(rowColumns({ cells: [{ ...cell, span: 2 }, { ...cell, span: 3 }] })).toBe(4);
    expect(rowColumns({ cells: [{ ...cell, kind: "widget", span: 1 }] })).toBe(4);
  });
});

describe("live preview", () => {
  const document = buildTemplate("PUBLIC_SERVICE");
  const catalog = buildCatalog(document, []);

  it("builds its values synthetically and honours viewer access", () => {
    const base = {
      layout: document.models.FIXED_TERM,
      catalog,
      recordKind: "CONTRACT" as const,
      modelName: "Fixed-term",
      modelCode: "FIXED_TERM",
      emptyFieldDisplay: "DASH" as const,
    };
    const asHr = sampleDisplayContext({ ...base, access: HR });
    const asStaff = sampleDisplayContext({ ...base, access: STAFF });
    const facts = (context: typeof asHr) => resolveQuickFacts(context).flatMap((group) => group.facts.map((fact) => fact.field));
    expect(facts(asHr)).toContain("base_salary");
    expect(facts(asStaff)).not.toContain("base_salary");
    expect(resolveOverviewSections(asStaff).length).toBeGreaterThan(0);
  });

  it("previews an open-ended model without inventing an end date", () => {
    const context = sampleDisplayContext({
      layout: document.models.PERMANENT,
      catalog,
      recordKind: "CONTRACT",
      modelName: "Permanent",
      modelCode: "PERMANENT",
      access: HR,
      emptyFieldDisplay: "DASH",
    });
    if (document.models.PERMANENT.capture.end_date?.visibility === "HIDDEN") {
      expect(context.displayValues.end_date).toBeNull();
      expect(context.displayValues.remaining_period).toBeNull();
    }
  });
});

describe("register columns", () => {
  const document = buildTemplate("STATE_ENTERPRISE");
  const secret = field("medical_grade", "TEXT", { accessLevel: "HR_ONLY" });
  const catalog = buildCatalog(document, [secret]);

  it("offers custom fields as columns and marks restricted ones", () => {
    const option = registerColumnOptions(catalog).find((entry) => entry.key === "medical_grade");
    expect(option).toMatchObject({ group: "Custom" });
    expect(option?.access).not.toBe("ALL");
  });

  it("removes columns the viewer may not read", () => {
    const view = { ...CLASSIC_VIEW, columns: [...CLASSIC_VIEW.columns, { field: "medical_grade" }, { field: "base_salary" }] };
    const forHr = resolveRegisterColumns(view, catalog, HR).map((column) => column.field);
    const forStaff = resolveRegisterColumns(view, catalog, STAFF).map((column) => column.field);
    expect(forHr).toEqual(expect.arrayContaining(["medical_grade", "base_salary"]));
    expect(forStaff).not.toContain("medical_grade");
    expect(forStaff).not.toContain("base_salary");
  });
});

describe("reconciliation", () => {
  const record = (extra: Partial<ReconcileRecord>): ReconcileRecord => ({
    id: "r1",
    organizationId: "org",
    employeeId: "e1",
    contractId: "c1",
    modelCode: "FIXED_TERM",
    modelKind: "CONTRACT",
    internalReference: "ER-000001",
    substantiveRecordId: null,
    status: null,
    needsReview: false,
    reviewReason: null,
    classificationSource: "MIGRATION_INFERRED",
    ...extra,
  });
  const contract = { id: "c1", organizationId: "org", employeeId: "e1", contractType: "FIXED_TERM", hasEndDate: true };

  it("is clean when every contract has one record and the counter is ahead", () => {
    const report = reconcileEmploymentRecords({ contracts: [contract], records: [record({})], sequences: [{ organizationId: "org", currentNumber: 1 }] });
    expect(report.ok).toBe(true);
    expect(report.mapping).toEqual([{ contractType: "FIXED_TERM", modelCode: "FIXED_TERM", count: 1 }]);
  });

  it("reports missing records, a stale counter and orphaned acting appointments", () => {
    const report = reconcileEmploymentRecords({
      contracts: [contract, { ...contract, id: "c2" }],
      records: [
        record({}),
        record({ id: "r2", contractId: null, modelCode: "ACTING", modelKind: "CONCURRENT", internalReference: "ER-000007", substantiveRecordId: "missing" }),
      ],
      sequences: [{ organizationId: "org", currentNumber: 2 }],
    });
    expect(report.ok).toBe(false);
    expect(report.issues.map((issue) => issue.code).sort()).toEqual(["CONCURRENT_WITHOUT_SUBSTANTIVE", "CONTRACT_WITHOUT_RECORD", "SEQUENCE_BEHIND"]);
  });

  it("lists records awaiting review without counting them as failures", () => {
    const report = reconcileEmploymentRecords({
      contracts: [{ ...contract, contractType: "PERMANENT", hasEndDate: false }],
      records: [record({ modelCode: "PERMANENT", needsReview: true, reviewReason: "Confirm the model." })],
      sequences: [{ organizationId: "org", currentNumber: 1 }],
    });
    expect(report.ok).toBe(true);
    expect(report.reviewByReason).toEqual([{ reason: "Confirm the model.", count: 1 }]);
  });
});

describe("file links", () => {
  it("links only stored FILE values on a saved record", () => {
    const fields = [field("scan", "FILE"), field("empty_scan", "FILE"), field("note", "TEXT")];
    const values = new Map([
      ["scan", stored({ valueRefId: "file_1" })],
      ["note", stored({ valueText: "x" })],
    ]);
    expect(fileValueLinks("emp 1", "rec_1", fields, values)).toEqual({
      scan: "/people/employees/emp%201/employment-records/rec_1/files/scan",
    });
    expect(fileValueLinks("emp", null, fields, values)).toEqual({});
  });
});
