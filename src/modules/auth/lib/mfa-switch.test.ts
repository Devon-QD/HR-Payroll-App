import { describe, expect, it } from "vitest";

import { parseMfaSwitch } from "@/src/modules/auth/lib/mfa-switch";

describe("two-step verification switch", () => {
  it("is on unless explicitly switched off", () => {
    expect(parseMfaSwitch(null).enabled).toBe(true);
    expect(parseMfaSwitch(undefined).enabled).toBe(true);
    expect(parseMfaSwitch({}).enabled).toBe(true);
    expect(parseMfaSwitch({ enabled: true }).enabled).toBe(true);
    expect(parseMfaSwitch({ enabled: "false" }).enabled).toBe(true);
    expect(parseMfaSwitch([false]).enabled).toBe(true);
    expect(parseMfaSwitch({ enabled: false }).enabled).toBe(false);
  });
});
