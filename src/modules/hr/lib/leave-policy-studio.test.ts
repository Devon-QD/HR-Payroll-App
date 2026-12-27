import { describe, expect, it } from "vitest";

import { searchStudioRows, STUDIO_SECTIONS, studioSection, versionTone } from "./leave-policy-studio";

describe("Leave Policy Studio", () => {
  it("has the eight sections, and opens the first for anything else", () => {
    expect(STUDIO_SECTIONS.map((section) => section.label)).toEqual(["Employment profiles", "Leave catalogue", "Entitlements", "Rules and conditions", "Documentation", "Approval workflows", "Payroll treatment", "Policy history"]);
    expect(studioSection("payroll").key).toBe("payroll");
    expect(studioSection("nonsense").key).toBe("profiles");
    expect(studioSection(["payroll", "history"]).key).toBe("profiles");
  });
  it("finds rows by every word, wherever it stands", () => {
    const rows = [
      { id: "1", title: "Contract employees", href: "/a", status: { label: "Draft", tone: "wait" as const }, lines: ["15 days a year"] },
      { id: "2", title: "Public officers", href: "/b", lines: ["20 days a year"] },
    ];
    expect(searchStudioRows(rows, " DAYS draft ").map((row) => row.id)).toEqual(["1"]);
    expect(searchStudioRows(rows, "")).toHaveLength(2);
    expect(searchStudioRows(rows, "maternity")).toEqual([]);
  });
  it("marks only a version in force as good", () => {
    expect(["IN_FORCE", "SCHEDULED", "DRAFT", "SUPERSEDED", "DISCARDED"].map(versionTone)).toEqual(["good", "wait", "wait", "off", "off"]);
  });
});
