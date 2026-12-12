import { describe, expect, it } from "vitest";

import {
  applyLater,
  dueLabel,
  dueTone,
  orderByDeadline,
  parseNeedsYouDay,
  updateNeedsYouDay,
} from "@/src/core/dashboard/needs-you-queue";

const item = (id: string, dueInDays?: number, urgency: "high" | "medium" | "low" = "medium") => ({
  id,
  urgency,
  ...(dueInDays !== undefined ? { dueInDays } : {}),
});

describe("orderByDeadline", () => {
  it("puts overdue first, then the nearest date, with undated items after the month", () => {
    const ordered = orderByDeadline([
      item("contract", 60),
      item("files"),
      item("probation", 19),
      item("loans", undefined, "high"),
      item("leave", 9, "high"),
      item("task", -3, "high"),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(["task", "loans", "leave", "probation", "files", "contract"]);
  });
});

describe("applyLater", () => {
  it("moves put-off items to the back and ignores ones that are gone", () => {
    const items = [item("a"), item("b"), item("c")];
    expect(applyLater(items, ["b", "gone", "a"]).map((entry) => entry.id)).toEqual(["c", "b", "a"]);
  });
});

describe("due labels", () => {
  it("says how long is left or how late it is", () => {
    expect([-2, -1, 0, 1, 5].map(dueLabel)).toEqual(["2 days late", "1 day late", "Today", "1 day left", "5 days left"]);
    expect(dueTone(item("a", 7))).toBe("danger");
    expect(dueTone(item("a", 30))).toBe("warning");
    expect(dueTone(item("a"))).toBe("default");
  });
});

describe("done today", () => {
  it("counts only items that were open earlier today and are now gone", () => {
    const first = updateNeedsYouDay(parseNeedsYouDay(null, "2026-12-12"), ["a", "b"]);
    expect(first.doneCount).toBe(0);
    const stored = parseNeedsYouDay(JSON.stringify(first.next), "2026-12-12");
    expect(updateNeedsYouDay(stored, ["b", "c"])).toEqual({
      next: { day: "2026-12-12", seen: ["a", "b", "c"] },
      doneCount: 1,
    });
  });

  it("starts again the next day, and copes with a damaged value", () => {
    expect(parseNeedsYouDay('{"day":"2026-12-11","seen":["a"]}', "2026-12-12").seen).toEqual([]);
    expect(parseNeedsYouDay("{", "2026-12-12").seen).toEqual([]);
    expect(parseNeedsYouDay("null", "2026-12-12").seen).toEqual([]);
  });
});
