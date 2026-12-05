import { describe, expect, it } from "vitest";

import { parseMotionPreference, parseMotionSetting, shouldReduceMotion } from "@/src/lib/theme/motion";

describe("animations setting", () => {
  it("is on for everyone unless the site chose to follow devices", () => {
    expect(parseMotionSetting(null)).toBe("on");
    expect(parseMotionSetting({ mode: "device" })).toBe("device");
    expect(parseMotionSetting({ mode: "nonsense" })).toBe("on");
    expect(parseMotionSetting("device")).toBe("device");
  });

  it("reads the personal choice", () => {
    expect(parseMotionPreference("off")).toBe("off");
    expect(parseMotionPreference(undefined)).toBe("default");
  });

  it("animates on a reduce-motion device when the site says on", () => {
    expect(shouldReduceMotion("on", "default", true)).toBe(false);
    expect(shouldReduceMotion("device", "default", true)).toBe(true);
    expect(shouldReduceMotion("device", "default", false)).toBe(false);
  });

  it("always honours a person who turned animations off", () => {
    expect(shouldReduceMotion("on", "off", false)).toBe(true);
    expect(shouldReduceMotion("device", "off", false)).toBe(true);
  });
});
