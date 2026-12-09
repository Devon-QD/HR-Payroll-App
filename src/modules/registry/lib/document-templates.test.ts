import { describe, expect, it } from "vitest";

import { fillTemplate, placeholdersIn, SAMPLE_TEMPLATE, TEMPLATE_PLACEHOLDERS } from "@/src/modules/registry/lib/document-templates";

describe("document templates", () => {
  it("fills known placeholders, keeps unknown ones visible and reports missing required values", () => {
    const filled = fillTemplate("Ref {{reference}} / {{ subject }} / {{nonsense}} / {{officer}}", { reference: "BN/2026/1", subject: "Fees", officer: " " }, [
      "reference",
      "officer",
      "bogus",
    ]);
    expect(filled.text).toBe("Ref BN/2026/1 / Fees / {{nonsense}} / ");
    expect(filled.unknown).toEqual(["nonsense"]);
    expect(filled.missing).toEqual(["officer"]);
  });

  it("lists the placeholders a body uses once each, and the sample uses only real ones", () => {
    expect(placeholdersIn("{{a}} {{b}} {{a}}")).toEqual(["a", "b"]);
    const keys = TEMPLATE_PLACEHOLDERS.map((row) => row.key as string);
    for (const key of placeholdersIn(SAMPLE_TEMPLATE)) expect(keys).toContain(key);
  });
});
