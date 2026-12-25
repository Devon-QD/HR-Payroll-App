import { describe, expect, it } from "vitest";

import { requestLineStock } from "@/src/modules/inventory/lib/request-stock";

const line = (wanted: number, free: number, reorderAt: number | null = null, held = 0) =>
  requestLineStock({ name: "Paper", wanted, free, reorderAt, held, label: (n) => `${n} boxes` });

describe("requestLineStock", () => {
  it("says what approving leaves", () => {
    expect(line(2, 8)).toMatchObject({ asked: "2 boxes", free: "8 boxes", after: "6 boxes", tone: "ok", held: null });
  });

  it("warns at and below the reorder point", () => {
    expect(line(8, 12, 6)).toMatchObject({ after: "4 boxes, below the reorder point of 6", tone: "low" });
    expect(line(6, 12, 6)).toMatchObject({ after: "6 boxes, at the reorder point of 6", tone: "low" });
  });

  it("says how many short", () => {
    expect(line(5, 3, 2)).toMatchObject({ after: "2 boxes short", tone: "short" });
  });

  it("does not take what is held twice", () => {
    expect(line(3, 9, null, 3)).toMatchObject({ after: "9 boxes", held: "3 boxes" });
    expect(line(3, 9, null, 1)).toMatchObject({ after: "7 boxes" });
  });

  it("keeps part quantities exact", () => {
    expect(line(0.1, 0.3)).toMatchObject({ after: "0.2 boxes" });
  });
});
