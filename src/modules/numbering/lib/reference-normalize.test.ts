import { describe, expect, it } from "vitest";

import { namespaceFor, normalizeReference, validateDisplayedReference } from "./reference-normalize";

describe("normalizeReference", () => {
  it("keeps exact references as typed (trimmed)", () => {
    expect(normalizeReference("  ec 228/2026 ", "EXACT")).toBe("ec 228/2026");
  });
  it("standard ignores case and repeated spaces", () => {
    expect(normalizeReference("ec  228/2026")).toBe("EC 228/2026");
  });
  it("can ignore separators", () => {
    expect(normalizeReference("EC 228/2026", "IGNORE_SEPARATORS")).toBe(normalizeReference("ec-228-2026", "IGNORE_SEPARATORS"));
  });
  it("namespaces external references by authority", () => {
    expect(namespaceFor(null)).toBe("INTERNAL");
    expect(namespaceFor("a1")).toBe("AUTH:a1");
  });
  it("validates displayed references", () => {
    expect(validateDisplayedReference("")).toMatch(/Enter/);
    expect(validateDisplayedReference("ECM-228/2026")).toBeNull();
    expect(validateDisplayedReference("x<script>")).toMatch(/may contain/);
  });
});
