import { describe, expect, it } from "vitest";

import { localDateLabel, localGreeting } from "@/src/core/dashboard/greeting";

describe("home greeting", () => {
  it("follows Trinidad time when the server is on UTC", () => {
    const eveningThere = new Date("2026-12-12T01:29:00Z");
    expect(localGreeting(eveningThere)).toBe("Good evening");
    expect(localDateLabel(eveningThere)).toBe("Friday, 11 December");
  });

  it("is morning, afternoon, and evening at the local hour", () => {
    expect(localGreeting(new Date("2026-12-12T12:00:00Z"))).toBe("Good morning");
    expect(localGreeting(new Date("2026-12-12T16:30:00Z"))).toBe("Good afternoon");
    expect(localGreeting(new Date("2026-12-12T21:00:00Z"))).toBe("Good evening");
  });
});
