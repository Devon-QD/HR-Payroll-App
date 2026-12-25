import { describe, expect, it } from "vitest";

import { grossChangeNote } from "./pay-run-gross-change";

const runs = (before: number, now: number) => [
  { label: "November 2026", gross: before },
  { label: "December 2026", gross: now },
];

describe("grossChangeNote", () => {
  it("says higher, lower or the same", () => {
    expect(grossChangeNote(runs(100_000, 103_100))).toBe("Gross is 3.1% higher than November 2026.");
    expect(grossChangeNote(runs(100_000, 95_000))).toBe("Gross is 5.0% lower than November 2026.");
    expect(grossChangeNote(runs(100_000, 100_001))).toBe("Gross is about the same as November 2026.");
  });
  it("says nothing without an earlier run to compare", () => {
    expect(grossChangeNote(runs(0, 100))).toBeNull();
    expect(grossChangeNote([{ label: "December 2026", gross: 1 }])).toBeNull();
  });
});
