import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CALENDAR_KIND_COLOURS } from "@/src/modules/hr/lib/calendar-events";
import { LEAVE_COLOUR_HEX, LEAVE_COLOURS, leaveColourHex } from "@/src/modules/hr/lib/leave-colours";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";

describe("leave colours", () => {
  it("keeps the Excel values in step with the light tokens", () => {
    const css = readFileSync("app/globals.css", "utf8");
    for (const [key, hex] of Object.entries(LEAVE_COLOUR_HEX)) {
      // The first is the light one; the dark theme sets its own further down.
      expect(css.match(new RegExp(`--leave-${key}: (#[0-9a-f]{6});`))?.[1]).toBe(hex);
    }
  });

  it("gives the calendar and every other page the same colour", () => {
    const sick = resolveLeaveDisplayColour({ leaveTypeCategory: "SICK" });
    expect(sick).toBe(LEAVE_COLOURS.sick);
    expect(CALENDAR_KIND_COLOURS.sick).toBe(sick);
    expect(CALENDAR_KIND_COLOURS["other-leave"]).toBe(LEAVE_COLOURS.other);
  });

  it("turns a token into its hex, and leaves a type's own colour alone", () => {
    expect(leaveColourHex(LEAVE_COLOURS.vacation)).toBe("#00a182");
    expect(leaveColourHex("#336699")).toBe("#336699");
    expect(leaveColourHex(undefined)).toBe(LEAVE_COLOUR_HEX.other);
  });
});
