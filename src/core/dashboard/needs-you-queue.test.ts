import { describe, expect, it } from "vitest";

import { DEFAULT_ALERT_ROTATION, type AlertRotation } from "@/src/core/dashboard/alert-rotation";
import {
  applyLater,
  dueLabel,
  dueTone,
  orderByDeadline,
  parseNeedsYouDay,
  similarTo,
  stepThrough,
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

describe("similarTo", () => {
  const person = (id: string, category: string, dueInDays: number) => ({
    ...item(id, dueInDays),
    category,
    personName: `Person ${id}`,
  });
  const queue = orderByDeadline([
    person("p-late", "probation", 12),
    person("p-1", "probation", 3),
    person("contract", "contracts", 3),
    person("p-2", "probation", 3),
    { ...item("repair"), category: "assets" },
    { ...item("warranty"), category: "assets" },
  ]);
  const ids = (id: string, later: string[] = [], rotation: AlertRotation = DEFAULT_ALERT_ROTATION) =>
    similarTo(applyLater(queue, later), queue.find((entry) => entry.id === id)!, rotation, later).map((entry) => entry.id);

  it("takes the same kind only, nearest date first, whichever one is in focus", () => {
    expect(ids("p-1")).toEqual(["p-1", "p-2", "p-late"]);
    expect(ids("p-late")).toEqual(["p-1", "p-2", "p-late"]);
  });

  it("leaves an item alone when nothing else is like it", () => {
    expect(ids("contract")).toEqual(["contract"]);
  });

  it("lets asset reminders take turns, unless switched off", () => {
    expect(ids("repair")).toEqual(["repair", "warranty"]);
    expect(ids("repair", [], { kinds: ["probation"], withinDays: null })).toEqual(["repair"]);
  });

  it("follows the person's choice of kinds and dates", () => {
    expect(ids("p-1", [], { kinds: ["contracts"], withinDays: null })).toEqual(["p-1"]);
    expect(ids("p-1", [], { kinds: ["probation"], withinDays: 7 })).toEqual(["p-1", "p-2"]);
    expect(ids("p-late", [], { kinds: ["probation"], withinDays: 7 })).toEqual(["p-late"]);
  });

  it("does not bring back items put off with Later", () => {
    expect(ids("p-2", ["p-1"])).toEqual(["p-2", "p-late"]);
  });
});

describe("stepThrough", () => {
  it("moves one place and goes round at both ends", () => {
    const items = [item("a"), item("b"), item("c")];
    expect(stepThrough(items, "a", 1).id).toBe("b");
    expect(stepThrough(items, "c", 1).id).toBe("a");
    expect(stepThrough(items, "a", -1).id).toBe("c");
    expect(stepThrough([item("a")], "a", 1).id).toBe("a");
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
