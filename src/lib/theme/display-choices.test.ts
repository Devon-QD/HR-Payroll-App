import { describe, expect, it } from "vitest";

import { parseDisplayChoices } from "@/src/lib/theme/display-choices";

describe("choices that follow the person", () => {
  it("keeps what was chosen and leaves out the rest", () => {
    expect(parseDisplayChoices({ scheme: "dark", density: "large" })).toEqual({ scheme: "dark", density: "large" });
    expect(parseDisplayChoices(null)).toEqual({});
  });

  it("ignores anything it does not know", () => {
    expect(parseDisplayChoices({ scheme: "neon", density: 3, motion: "off", other: true })).toEqual({ motion: "off" });
    expect(parseDisplayChoices(["dark"])).toEqual({});
  });
});
