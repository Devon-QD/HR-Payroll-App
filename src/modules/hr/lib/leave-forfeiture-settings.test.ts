import { describe, expect, it } from "vitest";

import {
  DEFAULT_LEAVE_FORFEITURE_SETTINGS,
  parseLeaveForfeitureSettings,
} from "@/src/modules/hr/lib/leave-forfeiture-settings";

describe("parseLeaveForfeitureSettings", () => {
  it("returns defaults for empty input", () => {
    expect(parseLeaveForfeitureSettings(null)).toEqual(
      DEFAULT_LEAVE_FORFEITURE_SETTINGS,
    );
  });

  it("parses recipient toggles and role codes", () => {
    expect(
      parseLeaveForfeitureSettings({
        notifyEmployee: false,
        notifySupervisor: true,
        notifyHrRoleCodes: ["hr_administrator", "PAYROLL_ADMIN"],
        notifyLeaveManagers: false,
      }),
    ).toEqual({
      notifyEmployee: false,
      notifySupervisor: true,
      notifyHrRoleCodes: ["HR_ADMINISTRATOR", "PAYROLL_ADMIN"],
      notifyLeaveManagers: false,
      sendEmailAlerts: true,
      noticeDays: 30,
      warnCarriedOver: true,
    });
  });

  it("keeps a valid notice period and the carried-over switch", () => {
    const parsed = parseLeaveForfeitureSettings({ noticeDays: 45, warnCarriedOver: false });
    expect(parsed.noticeDays).toBe(45);
    expect(parsed.warnCarriedOver).toBe(false);
  });

  it("falls back to 30 days for an out-of-range notice period", () => {
    expect(parseLeaveForfeitureSettings({ noticeDays: 0 }).noticeDays).toBe(30);
    expect(parseLeaveForfeitureSettings({ noticeDays: 400 }).noticeDays).toBe(30);
    expect(parseLeaveForfeitureSettings({ noticeDays: 2.5 }).noticeDays).toBe(30);
  });
});
