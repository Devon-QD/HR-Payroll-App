import { describe, expect, it } from "vitest";

import { ageText, lifetimes, readDisposal, statusForReason, type CurrentAsset, type EndedAsset } from "./asset-lifetime";

const laptop = { key: "laptop", label: "Laptops" };
const ict = { key: "ict", label: "ICT" };
const ended = (id: string, over: Partial<EndedAsset> = {}): EndedAsset => ({ id, label: id, kind: laptop, department: ict, status: "RETIRED", start: "2020-01-01", end: "2024-01-01", reason: "TOO_OLD", proceeds: null, currency: "TTD", ...over });
const current = (id: string, start: string | null): CurrentAsset => ({ id, label: id, kind: laptop, department: ict, holder: null, start });

describe("no longer used", () => {
  it("asks what happened to it, and for a note only where the reason does not say enough", () => {
    const raw = { reason: "TOO_OLD", outcome: "SOLD", proceeds: "$1,250.50", note: null };
    expect(readDisposal(raw)).toEqual({ ok: true, value: { reason: "TOO_OLD", outcome: "SOLD", proceeds: "1250.50", note: null } });
    expect(readDisposal({ ...raw, proceeds: "" })).toMatchObject({ ok: true, value: { proceeds: null } });
    // Money only goes with a sale.
    expect(readDisposal({ ...raw, outcome: "PARTS" })).toMatchObject({ ok: true, value: { proceeds: null } });
    expect(readDisposal({ ...raw, outcome: null })).toMatchObject({ ok: false });
    expect(readDisposal({ ...raw, proceeds: "-5" })).toMatchObject({ ok: false });
    expect(readDisposal({ ...raw, reason: "OTHER" })).toMatchObject({ ok: false });
    expect(readDisposal({ ...raw, reason: "LOST" })).toMatchObject({ ok: false });
    expect(readDisposal({ ...raw, reason: "LOST", note: "Left in a taxi" })).toEqual({ ok: true, value: { reason: "LOST", outcome: null, proceeds: null, note: "Left in a taxi" } });
    expect([statusForReason("LOST"), statusForReason("STOLEN"), statusForReason("DAMAGED")]).toEqual(["LOST", "STOLEN", "RETIRED"]);
  });

  it("says an age in years and months", () => {
    expect([ageText(1521), ageText(365), ageText(60), ageText(3)]).toEqual(["4 years 2 months", "1 year", "2 months", "under a month"]);
  });

  it("leaves lost and stolen out of the average, and needs three", () => {
    const two = [ended("a"), ended("b", { end: "2022-01-01" }), ended("c", { status: "LOST", reason: "LOST", end: "2020-02-01" })];
    expect(lifetimes(two, [], "2026-01-01").kinds[0]).toMatchObject({ retired: 2, counted: 2, averageDays: null });
    const three = lifetimes([...two, ended("d", { end: "2023-01-01" })], [], "2026-01-01");
    expect(three.kinds[0]).toMatchObject({ retired: 3, averageDays: Math.round((1461 + 731 + 1096) / 3), shortestDays: 731, longestDays: 1461, reason: "TOO_OLD" });
    expect(three.totals).toMatchObject({ retired: 3, lost: 1, stolen: 0 });
  });

  it("counts what has no start date, or one after its end, and never guesses it", () => {
    const l = lifetimes([ended("a", { start: null }), ended("b", { start: "2025-01-01" }), ended("c", { reason: null })], [current("x", null)], "2026-01-01");
    expect(l.kinds[0]).toMatchObject({ retired: 3, counted: 1, averageDays: null });
    expect(l.totals).toMatchObject({ retiredNoDate: 2, inUseNoDate: 1 });
    expect(l.reasons).toEqual([{ key: "TOO_OLD", label: "Too old", count: 2 }, { key: "-", label: "Not recorded", count: 1 }]);
  });

  it("lists what is near the age its kind usually lasts, soonest first", () => {
    const l = lifetimes([ended("a"), ended("b"), ended("c")], [current("new", "2025-06-01"), current("near", "2022-04-01"), current("past", "2021-01-01"), current("none", null)], "2026-01-01");
    expect(l.next.map((n) => [n.id, n.dueOn])).toEqual([["past", "2025-01-01"], ["near", "2026-04-01"]]);
    expect(l.kinds[0]!.inUse).toBe(4);
  });

  it("puts the department that changes them fastest first, and adds up money by currency", () => {
    const hr = { key: "hr", label: "HR" };
    const l = lifetimes([...["a", "b", "c"].map((id) => ended(id, { proceeds: 100.1 })), ...["d", "e", "f"].map((id) => ended(id, { department: hr, end: "2021-01-01" })), ended("g", { department: null })], [], "2026-01-01");
    expect(l.departments.map((d) => d.label)).toEqual(["HR", "ICT", "No department"]);
    expect(l.totals.proceeds).toEqual([{ currency: "TTD", amount: 300.3 }]);
  });
});
