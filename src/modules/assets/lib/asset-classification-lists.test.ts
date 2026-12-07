import { describe, expect, it } from "vitest";

import {
  CLASSIFICATION_CODE_PATTERN,
  STARTER_CLASSIFICATIONS,
  classificationChoices,
  classificationCodeFromLabel,
  missingStarterClassifications,
  type ClassificationOption,
} from "./asset-classification-lists";

const option = (id: string, kind: ClassificationOption["kind"], label: string, isActive = true, sortOrder = 0): ClassificationOption => ({
  id,
  kind,
  code: classificationCodeFromLabel(label),
  label,
  description: null,
  isActive,
  sortOrder,
});

describe("asset classification lists", () => {
  it("starter values all pass the database code rule and are unique per kind", () => {
    for (const row of STARTER_CLASSIFICATIONS) expect(row.code).toMatch(CLASSIFICATION_CODE_PATTERN);
    const keys = STARTER_CLASSIFICATIONS.map((row) => `${row.kind}:${row.code}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("makes codes from labels", () => {
    expect(classificationCodeFromLabel("Shared / pooled")).toBe("SHARED_POOLED");
    expect(classificationCodeFromLabel("  loan pool ")).toBe("LOAN_POOL");
    expect(classificationCodeFromLabel("3rd party")).toBe("C_3RD_PARTY");
    expect(classificationCodeFromLabel("3rd party")).toMatch(CLASSIFICATION_CODE_PATTERN);
  });

  it("offers active values of one kind in order, plus a retired current value", () => {
    const options = [
      option("b", "USAGE", "Shared", true, 2),
      option("a", "USAGE", "Personal issue", true, 1),
      option("r", "USAGE", "Old value", false, 0),
      option("m", "MOBILITY", "Portable"),
    ];
    expect(classificationChoices(options, "USAGE", null).map((row) => row.id)).toEqual(["a", "b"]);
    expect(classificationChoices(options, "USAGE", "r").map((row) => row.id)).toEqual(["r", "a", "b"]);
    expect(classificationChoices(options, "MOBILITY", "r").map((row) => row.id)).toEqual(["m"]);
  });

  it("lists the starter values an organisation is missing", () => {
    expect(missingStarterClassifications([])).toHaveLength(STARTER_CLASSIFICATIONS.length);
    const missing = missingStarterClassifications([{ kind: "USAGE", code: "SHARED" }]);
    expect(missing).toHaveLength(STARTER_CLASSIFICATIONS.length - 1);
    expect(missing.some((row) => row.code === "SHARED")).toBe(false);
  });
});
