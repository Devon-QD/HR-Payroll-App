import { describe, expect, it } from "vitest";

import { monthAfter, payRunMonths, splitOpenRuns } from "./pay-runs-by-month";

type Kind = "REGULAR" | "CORRECTION" | "OFF_CYCLE";
const run = (id: string, periodKey: string, over: Partial<{ status: string; runKind: Kind; payeeGroup: string | null; currency: string; totalGross: number; totalNet: number }> = {}) => ({
  id, status: "CLOSED", runKind: "REGULAR" as Kind, payeeGroup: "EMPLOYEE" as string | null, currency: "TTD", totalGross: 100.1, totalNet: 80.2, period: { name: periodKey, periodKey }, ...over,
});

describe("splitOpenRuns", () => {
  const ids = (runs: Array<{ id: string }>) => runs.map((item) => item.id);

  it("works on this month first, staff before board, and keeps a forgotten draft in sight", () => {
    const { now, later, past } = splitOpenRuns(
      [run("board", "2027-01", { status: "DRAFT", payeeGroup: "BOARD" }), run("staff", "2027-01", { status: "APPROVED" }), run("old", "2026-03", { status: "DRAFT" }), run("ahead", "2027-02", { status: "DRAFT" }), run("dec", "2026-12", { status: "POSTED" })],
      "2026-12",
    );
    expect(ids(now)).toEqual(["staff", "board"]);
    expect(ids(later)).toEqual(["old", "ahead"]);
    expect(ids(past)).toEqual(["dec"]);
  });

  it("shows the latest when every open run is from before this month", () => {
    const { now, later } = splitOpenRuns([run("a", "2026-03", { status: "DRAFT" }), run("b", "2026-05", { status: "DRAFT" })], "2026-12");
    expect([ids(now), ids(later)]).toEqual([["b"], ["a"]]);
  });

  it("has nothing open when all are posted", () => {
    expect(splitOpenRuns([run("a", "2026-03")], "2026-12").now).toEqual([]);
  });
});

describe("payRunMonths", () => {
  it("adds staff and board apart, to the cent, newest month first", () => {
    const [december, november] = payRunMonths([
      run("nov", "2026-11", { payeeGroup: null }),
      run("fix", "2026-12", { runKind: "CORRECTION", totalGross: 0.2, totalNet: 0.1 }),
      run("board", "2026-12", { payeeGroup: "BOARD", totalGross: 24, totalNet: 19 }),
      run("staff", "2026-12"),
    ]);
    expect(december).toMatchObject({ staff: { gross: 100.3, net: 80.3 }, board: { gross: 24, net: 19 }, note: "Includes 1 correction run", finished: true });
    expect(december!.runs.map((item) => item.id)).toEqual(["staff", "board", "fix"]);
    expect(november).toMatchObject({ staff: { gross: 100.1, net: 80.2 }, board: null, note: null });
  });

  it("is only finished when every run is", () => {
    expect(payRunMonths([run("a", "2026-12"), run("b", "2026-12", { status: "POSTED", payeeGroup: "BOARD" })])[0]).toMatchObject({ finished: false, statusLabel: "Posted" });
  });

  it("never adds two currencies together", () => {
    expect(payRunMonths([run("a", "2026-12"), run("b", "2026-12", { currency: "USD" })])).toHaveLength(2);
  });
});

it("monthAfter goes over the year end", () => {
  expect([monthAfter("2026-12"), monthAfter("2026-08")]).toEqual(["2027-01", "2026-09"]);
});
