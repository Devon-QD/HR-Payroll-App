import { describe, expect, it } from "vitest";

import { fitBandTabs } from "./band-tabs-fit";

const widths = [100, 80, 80, 120, 100, 80, 100, 80]; // 8 tabs
const base = { widths, moreWidth: 70, gap: 2, activeIndex: 0, hasFixedMore: true };

describe("fitBandTabs", () => {
  it("shows every tab with no More menu when they all fit", () => {
    expect(
      fitBandTabs({ ...base, hasFixedMore: false, available: 2000 }),
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("keeps room for More when secondary tabs exist", () => {
    // 740 + 14 gaps = 754 for all eight; + More (70 + 2) = 826.
    expect(fitBandTabs({ ...base, available: 826 })).toHaveLength(8);
    expect(fitBandTabs({ ...base, available: 825 })).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("moves overflow into More in order", () => {
    expect(fitBandTabs({ ...base, available: 420 })).toEqual([0, 1, 2]);
  });

  it("always keeps the active tab visible", () => {
    const shown = fitBandTabs({ ...base, activeIndex: 7, available: 420 });
    expect(shown).toContain(7);
    // 100 + 80 + 80 + 80 + More 70 + 4 gaps = 418.
    expect(shown).toEqual([0, 1, 2, 7]);
  });

  it("shows at least the active tab on a tiny row", () => {
    expect(fitBandTabs({ ...base, activeIndex: 3, available: 50 })).toEqual([3]);
  });

  it("never needs a second row at any width from 390 to 1920", () => {
    for (let available = 358; available <= 1920; available += 7) {
      for (const activeIndex of [0, 4, 7]) {
        const shown = fitBandTabs({ ...base, activeIndex, available });
        const used =
          shown.reduce((sum, i) => sum + widths[i], 0) + 70 + 2 * shown.length;
        if (shown.length > 1) expect(used).toBeLessThanOrEqual(available);
      }
    }
  });
});
