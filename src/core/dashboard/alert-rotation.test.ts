import { describe, expect, it } from "vitest";

import {
  DEFAULT_ALERT_ROTATION,
  describeAlertRotation,
  mayRotate,
  parseAlertRotation,
} from "@/src/core/dashboard/alert-rotation";

describe("parseAlertRotation", () => {
  it("rotates every kind at any date until someone chooses", () => {
    for (const value of [undefined, null, "x", {}]) expect(parseAlertRotation(value)).toEqual(DEFAULT_ALERT_ROTATION);
  });

  it("keeps a saved choice, including none, and drops unknown values", () => {
    expect(parseAlertRotation({ kinds: ["leave", "gone", "probation"], withinDays: 7 })).toEqual({
      kinds: ["probation", "leave"],
      withinDays: 7,
    });
    expect(parseAlertRotation({ kinds: [], withinDays: 5 })).toEqual({ kinds: [], withinDays: null });
  });
});

describe("mayRotate", () => {
  const alert = (category: string, dueInDays?: number) => ({ category, personName: "Ann", dueInDays });

  it("follows the ticked kinds", () => {
    const rotation = parseAlertRotation({ kinds: ["probation"], withinDays: null });
    expect(mayRotate(alert("probation", 20), rotation)).toBe(true);
    expect(mayRotate(alert("contracts", 2), rotation)).toBe(false);
    expect(mayRotate({ category: "probation" }, rotation)).toBe(false);
  });

  it("follows the date limit, with overdue always in and undated out", () => {
    const rotation = parseAlertRotation({ withinDays: 7 });
    expect([-3, 7, 8, undefined].map((days) => mayRotate(alert("lifecycle", days), rotation))).toEqual([true, true, false, false]);
    expect(mayRotate(alert("lifecycle"), DEFAULT_ALERT_ROTATION)).toBe(true);
  });
});

describe("describeAlertRotation", () => {
  it("says what was chosen in words", () => {
    expect(describeAlertRotation({ kinds: ["probation", "leave"], withinDays: 7 })).toBe("Probations ending, Leave to approve; within 7 days");
    expect(describeAlertRotation({ kinds: [], withinDays: null })).toBe("none");
  });
});
