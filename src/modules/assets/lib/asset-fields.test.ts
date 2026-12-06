import { describe, expect, it } from "vitest";

import {
  ancestry,
  attributeInputName,
  categoryTreeOrder,
  effectiveFields,
  formatAttributeValue,
  groupFor,
  legacyCategoryFor,
  mergeAttributes,
  parseFieldOptions,
  validateAttributes,
  wouldCreateCycle,
  type CategoryNode,
  type FieldDefinition,
} from "@/src/modules/assets/lib/asset-fields";

const node = (partial: Partial<CategoryNode> & Pick<CategoryNode, "id">): CategoryNode => ({
  code: partial.id.toUpperCase(),
  name: partial.id,
  parentId: null,
  managementGroupId: null,
  legacyCategory: null,
  isActive: true,
  sortOrder: 0,
  ...partial,
});

// ICT ─ Computers (COMPUTER_EQUIPMENT) ─ Laptops ─ Rugged laptops
//     └ Phones
const nodes: CategoryNode[] = [
  node({ id: "ict", name: "ICT", managementGroupId: "grp-ict" }),
  node({ id: "computers", name: "Computers", parentId: "ict", legacyCategory: "COMPUTER_EQUIPMENT" }),
  node({ id: "laptops", name: "Laptops", parentId: "computers" }),
  node({ id: "rugged", name: "Rugged laptops", parentId: "laptops", managementGroupId: "grp-field" }),
  node({ id: "phones", name: "Phones", parentId: "ict", sortOrder: -1 }),
  node({ id: "misc", name: "Misc" }),
];

const field = (partial: Partial<FieldDefinition> & Pick<FieldDefinition, "id" | "key" | "categoryDefinitionId">): FieldDefinition => ({
  label: partial.key,
  fieldType: "TEXT",
  required: false,
  options: [],
  helpText: null,
  isActive: true,
  sortOrder: 0,
  ...partial,
});

const fields: FieldDefinition[] = [
  field({ id: "f1", key: "hostname", categoryDefinitionId: "computers", label: "Hostname" }),
  field({ id: "f2", key: "ram_gb", categoryDefinitionId: "laptops", label: "RAM (GB)", fieldType: "NUMBER", required: true }),
  field({ id: "f3", key: "hostname", categoryDefinitionId: "laptops", label: "Laptop hostname" }),
  field({ id: "f4", key: "os", categoryDefinitionId: "laptops", label: "OS", fieldType: "SELECT", options: ["Windows 11", "Ubuntu"] }),
  field({ id: "f5", key: "old_field", categoryDefinitionId: "laptops", isActive: false }),
  field({ id: "f6", key: "encrypted", categoryDefinitionId: "laptops", label: "Encrypted", fieldType: "BOOLEAN" }),
  field({ id: "f7", key: "warranty_check", categoryDefinitionId: "laptops", label: "Checked", fieldType: "DATE" }),
];

describe("category tree", () => {
  it("walks to the root, nearest first", () => {
    expect(ancestry("rugged", nodes).map((n) => n.id)).toEqual(["rugged", "laptops", "computers", "ict"]);
  });

  it("refuses a parent that is the category itself or below it", () => {
    expect(wouldCreateCycle("computers", "rugged", nodes)).toBe(true);
    expect(wouldCreateCycle("computers", "computers", nodes)).toBe(true);
    expect(wouldCreateCycle("phones", "computers", nodes)).toBe(false);
    expect(wouldCreateCycle("phones", null, nodes)).toBe(false);
  });

  it("stops on a loop already in the data", () => {
    const loop = [node({ id: "a", parentId: "b" }), node({ id: "b", parentId: "a" })];
    expect(ancestry("a", loop).map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("the built-in category comes from the nearest ancestor that has one, else OTHER", () => {
    expect(legacyCategoryFor("rugged", nodes)).toBe("COMPUTER_EQUIPMENT");
    expect(legacyCategoryFor("phones", nodes)).toBe("OTHER");
    expect(legacyCategoryFor("missing", nodes)).toBe("OTHER");
  });

  it("the group is the category's own, else inherited", () => {
    expect(groupFor("laptops", nodes)).toBe("grp-ict");
    expect(groupFor("rugged", nodes)).toBe("grp-field");
    expect(groupFor("misc", nodes)).toBeNull();
  });

  it("orders the tree depth-first by sort order then name", () => {
    expect(categoryTreeOrder(nodes).map((n) => `${n.depth}:${n.id}`)).toEqual([
      "0:ict",
      "1:phones",
      "1:computers",
      "2:laptops",
      "3:rugged",
      "0:misc",
    ]);
  });
});

describe("fields", () => {
  it("inherits ancestors' active fields; a child field with the same key wins", () => {
    const keys = effectiveFields("rugged", nodes, fields).map((f) => `${f.key}:${f.label}`);
    expect(keys).toContain("hostname:Laptop hostname");
    expect(keys).not.toContain("hostname:Hostname");
    expect(keys).not.toContain("old_field:old_field");
    expect(effectiveFields("computers", nodes, fields).map((f) => f.key)).toEqual(["hostname"]);
  });

  const laptopFields = effectiveFields("laptops", nodes, fields);
  const form = (values: Record<string, string>) => (name: string) =>
    Object.entries(values).find(([key]) => attributeInputName(key) === name)?.[1] ?? "";

  it("accepts and types valid values; blank optional values are left out", () => {
    const result = validateAttributes(
      laptopFields,
      form({ ram_gb: "16", os: "Ubuntu", encrypted: "on", warranty_check: "2027-02-01" }),
    );
    expect(result).toEqual({
      ok: true,
      values: { ram_gb: 16, os: "Ubuntu", encrypted: true, warranty_check: "2027-02-01" },
    });
  });

  it("reports every problem by key", () => {
    const result = validateAttributes(
      laptopFields,
      form({ os: "Windows 95", warranty_check: "01/02/2027", hostname: "x".repeat(501) }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["hostname", "os", "ram_gb", "warranty_check"]);
      expect(result.errors.ram_gb).toContain("required");
    }
  });

  it("rejects non-numbers for number fields", () => {
    const result = validateAttributes(laptopFields, form({ ram_gb: "lots" }));
    expect(!result.ok && result.errors.ram_gb).toContain("number");
  });

  it("an unticked yes/no is stored as no", () => {
    const result = validateAttributes(laptopFields, form({ ram_gb: "8" }));
    expect(result.ok && result.values.encrypted).toBe(false);
  });

  it("keeps a stored choice that has since been taken off the list", () => {
    const result = validateAttributes(laptopFields, form({ ram_gb: "8", os: "Windows 10" }), {
      os: "Windows 10",
    });
    expect(result.ok && result.values.os).toBe("Windows 10");
  });

  it("an edit replaces the category's values, clears blanked ones, keeps the rest", () => {
    const merged = mergeAttributes(
      { hostname: "old", ram_gb: 8, legacy_note: "keep me" },
      laptopFields,
      { ram_gb: 16 },
    );
    expect(merged).toEqual({ legacy_note: "keep me", ram_gb: 16 });
  });

  it("formats values for display", () => {
    expect(formatAttributeValue({ fieldType: "BOOLEAN" }, true)).toBe("Yes");
    expect(formatAttributeValue({ fieldType: "BOOLEAN" }, false)).toBe("No");
    expect(formatAttributeValue({ fieldType: "NUMBER" }, 16)).toBe("16");
    expect(formatAttributeValue({ fieldType: "TEXT" }, undefined)).toBe("—");
  });

  it("parses choice options one per line, trimmed and unique", () => {
    expect(parseFieldOptions(" A \n\nB\r\nA\n")).toEqual(["A", "B"]);
  });
});
