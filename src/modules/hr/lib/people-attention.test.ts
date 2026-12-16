import { describe, expect, it } from "vitest";

import type { OverviewItem } from "@/src/modules/hr/lib/lifecycle-overview";

import { attentionPeople, buildPeopleAttention, parseAttentionKind } from "./people-attention";

const item = (over: Partial<OverviewItem>): OverviewItem => ({
  key: "k", kind: "DOCUMENTS", label: "Documents missing", detail: null, href: "/x", due: null, overdue: false, urgent: false, who: null, ...over,
});

describe("people attention", () => {
  const attention = buildPeopleAttention(
    [
      { id: "a", items: [item({ key: "d" }), item({ key: "p", kind: "PROBATION", label: "Probation decision", due: "2027-01-10", overdue: true })] },
      { id: "b", items: [] },
      { id: "gone", items: [item({ key: "x" })] },
    ],
    [{ employeeId: "b", contractId: "c1", endDate: "2027-02-01" }],
    new Set(["a", "b"]),
    (iso) => `on ${iso}`,
  );

  it("counts people per issue, contracts first, and skips people not listed", () => {
    expect(attention.issues).toEqual([
      { kind: "CONTRACT_ENDING", label: "Contracts ending within 90 days", people: 1 },
      { kind: "DOCUMENTS", label: "Missing documents", people: 1 },
      { kind: "PROBATION", label: "Probation", people: 1 },
    ]);
    expect(attention.items.gone).toBeUndefined();
  });

  it("puts overdue items first and words contract ends", () => {
    expect(attention.items.a!.map((i) => i.key)).toEqual(["p", "d"]);
    expect(attention.items.b![0]).toMatchObject({ label: "Contract ends on 2027-02-01", href: "/people/employees/b/contracts/c1" });
  });

  it("lists everyone with something, or only those with the chosen issue", () => {
    expect(attentionPeople(attention, undefined).sort()).toEqual(["a", "b"]);
    expect(attentionPeople(attention, "PROBATION")).toEqual(["a"]);
    expect(parseAttentionKind("PROBATION")).toBe("PROBATION");
    expect(parseAttentionKind("nope")).toBeUndefined();
  });
});
