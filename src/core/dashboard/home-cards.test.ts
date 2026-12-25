import { describe, expect, it } from "vitest";

import {
  applyHomeCardChange,
  arrangeHomeCards,
  cleanHiddenCards,
  homeLayout,
  type HomeSlotId,
} from "@/src/core/dashboard/home-cards";

describe("home cards", () => {
  it("ignores unknown, repeated and inherited names in a saved choice", () => {
    expect(cleanHiddenCards(["help", "help", "gone-card", "toString", 3, null])).toEqual(["help"]);
  });

  it("keeps both parts of Needs you hidden for someone who hid it as one card", () => {
    expect(cleanHiddenCards(["needs-you", "help"])).toEqual(["needs-you-focus", "needs-you-queue", "help"]);
    expect(
      applyHomeCardChange(cleanHiddenCards(["needs-you"]), { card: "needs-you-queue", shown: true }),
    ).toEqual(["needs-you-focus"]);
  });

  it("hides, shows and resets", () => {
    const hidden = applyHomeCardChange([], { card: "help", shown: false });
    expect(hidden).toEqual(["help"]);
    expect(applyHomeCardChange(hidden, { card: "help", shown: false })).toEqual(["help"]);
    expect(applyHomeCardChange(hidden, { card: "help", shown: true })).toEqual([]);
    expect(applyHomeCardChange(["help", "for-you"], "show-all")).toEqual([]);
  });

  it("keeps Needs you and Coming up together, and moves Coming up down on its own", () => {
    expect(arrangeHomeCards(["help", "coming-up", "needs-you"])).toEqual({
      lead: ["needs-you", "coming-up"],
      team: [],
      more: ["help"],
    });
    expect(arrangeHomeCards(["help", "coming-up"])).toEqual({ lead: [], team: [], more: ["coming-up", "help"] });
  });

  it("puts Coming up beside the other cards when nothing is waiting", () => {
    expect(arrangeHomeCards(["help", "coming-up", "needs-you", "for-you"], true)).toEqual({
      lead: ["needs-you"],
      team: [],
      more: ["for-you", "help", "coming-up"],
    });
  });

  it("puts work first only while there is some and the card shows", () => {
    expect(homeLayout({ needsYouShown: true, waiting: 3 })).toBe("work-first");
    expect(homeLayout({ needsYouShown: true, waiting: 0 })).toBe("clear");
    expect(homeLayout({ needsYouShown: false, waiting: 3 })).toBe("numbers-first");
  });

  it("places every visible card exactly once", () => {
    const placed: HomeSlotId[] = ["needs-you", "coming-up", "approvals", "team", "for-you", "announcements", "help"];
    for (let mask = 0; mask < 2 ** placed.length; mask += 1) {
      const visible = placed.filter((_, index) => mask & (1 << index));
      for (const nothingWaiting of [false, true]) {
        const { lead, team, more } = arrangeHomeCards(visible, nothingWaiting);
        expect([...lead, ...team, ...more].sort()).toEqual([...visible].sort());
      }
    }
  });
});
