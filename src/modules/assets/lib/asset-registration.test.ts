import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  ASSET_FIELD_TEMPLATES,
  findFieldTemplate,
  templateFieldsToAdd,
} from "@/src/modules/assets/lib/asset-field-templates";
import {
  FIELD_ENTRY_LEVELS,
  FIELD_KEY_PATTERN,
  cleanFieldUnit,
  effectiveEntryLevel,
  formatAttributeValue,
} from "@/src/modules/assets/lib/asset-fields";

const migration = readFileSync(
  path.resolve(__dirname, "../../../../prisma/migrations/20261229090000_asset_registration/migration.sql"),
  "utf8",
);

describe("Standard and Advanced Add", () => {
  it("keeps a required field on Standard Add", () => {
    expect(effectiveEntryLevel("ADVANCED", true)).toBe("STANDARD");
    expect(effectiveEntryLevel("ADVANCED", false)).toBe("ADVANCED");
    expect(effectiveEntryLevel("", false)).toBe("STANDARD");
    expect(effectiveEntryLevel("SOMETHING", false)).toBe("STANDARD");
    expect(effectiveEntryLevel(undefined, false)).toBe("STANDARD");
  });

  it("uses the same entry levels as the database, and existing fields stay on Standard", () => {
    const list = /"entryLevel" IN \(([^)]*)\)/.exec(migration)?.[1] ?? "";
    expect(list.split(",").map((v) => v.trim().replace(/'/g, ""))).toEqual([...FIELD_ENTRY_LEVELS]);
    expect(migration).toMatch(/"entryLevel" TEXT NOT NULL DEFAULT 'STANDARD'/);
    expect(migration).toMatch(/NOT "required" OR "entryLevel" = 'STANDARD'/);
  });

  it("is additive only", () => {
    const statements = migration
      .replace(/--.*$/gm, "")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) {
      expect(statement).toMatch(/^ALTER TABLE "assets"\."asset_field_definitions"\s+ADD /);
    }
  });

  it("keeps a unit only on number fields", () => {
    expect(cleanFieldUnit("NUMBER", " GB ")).toBe("GB");
    expect(cleanFieldUnit("NUMBER", "")).toBeNull();
    expect(cleanFieldUnit("TEXT", "GB")).toBeNull();
    expect(cleanFieldUnit("NUMBER", "x".repeat(30))).toHaveLength(20);
    expect(formatAttributeValue({ fieldType: "NUMBER", unit: "GB" }, 16)).toBe("16 GB");
    expect(formatAttributeValue({ fieldType: "NUMBER", unit: null }, 16)).toBe("16");
    expect(formatAttributeValue({ fieldType: "NUMBER", unit: "GB" }, null)).toBe("—");
  });
});

describe("field templates", () => {
  it("are valid field definitions", () => {
    const codes = new Set<string>();
    for (const template of ASSET_FIELD_TEMPLATES) {
      expect(codes.has(template.code)).toBe(false);
      codes.add(template.code);
      const keys = template.fields.map((field) => field.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const field of template.fields) {
        expect(field.key).toMatch(FIELD_KEY_PATTERN);
        if (field.fieldType === "SELECT") expect(field.options?.length ?? 0).toBeGreaterThanOrEqual(2);
        if (field.unit) expect(field.fieldType).toBe("NUMBER");
      }
    }
  });

  it("never ask for secrets", () => {
    for (const template of ASSET_FIELD_TEMPLATES) {
      for (const field of template.fields) {
        expect(`${field.key} ${field.label}`).not.toMatch(/password|passcode|\bpin\b|licen[cs]e[_ ]key|product[_ ]key|secret/i);
      }
    }
  });

  it("only add what the category does not already have", () => {
    const computer = findFieldTemplate("COMPUTER");
    expect(computer).not.toBeNull();
    const toAdd = templateFieldsToAdd(computer!, ["processor"], ["memory_gb"]);
    expect(toAdd.map((field) => field.key)).not.toContain("processor");
    expect(toAdd.map((field) => field.key)).not.toContain("memory_gb");
    expect(toAdd).toHaveLength(computer!.fields.length - 2);
    expect(templateFieldsToAdd(computer!, computer!.fields.map((f) => f.key), [])).toEqual([]);
    expect(findFieldTemplate("NOPE")).toBeNull();
  });
});
