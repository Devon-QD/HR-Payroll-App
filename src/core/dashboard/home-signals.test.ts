import { describe, expect, it } from "vitest";

import { filingReminder, td4Reminder } from "@/src/core/dashboard/home-signals";

describe("home statutory reminders", () => {
  it("shows the filing in the ten days before the 15th", () => {
    const reminder = filingReminder("2026-12-12");
    expect(reminder).toMatchObject({
      due: "2026-12-15",
      dueInDays: 3,
      reason: "November 2026 · due 15 Dec",
    });
  });

  it("keeps a filing that is a few days overdue and leaves a distant one off", () => {
    expect(filingReminder("2026-12-20")?.due).toBe("2026-12-15");
    expect(filingReminder("2026-12-01")).toBeNull();
  });

  it("shows TD4 in the three weeks before 28 February", () => {
    expect(td4Reminder("2027-02-10")).toMatchObject({
      due: "2027-02-28",
      reason: "Income year 2026 · due 28 Feb 2027",
    });
    expect(td4Reminder("2027-01-20")).toBeNull();
  });
});
