import { describe, expect, it } from "vitest";

import {
  DEFAULT_ALERT_ROTATION,
  describeAlertRotation,
  mayRotate,
  parseAlertRotation,
  resolveAlertRotation,
  rotationKindOf,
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
  const alert = (category: string, dueInDays?: number) => ({ id: "x", category, personName: "Ann", dueInDays });

  it("follows the ticked kinds", () => {
    const rotation = parseAlertRotation({ kinds: ["probation"], withinDays: null });
    expect(mayRotate(alert("probation", 20), rotation)).toBe(true);
    expect(mayRotate(alert("contracts", 2), rotation)).toBe(false);
    expect(mayRotate({ id: "x", category: "probation" }, rotation)).toBe(false);
  });

  it("follows the date limit, with overdue always in and undated out", () => {
    const rotation = parseAlertRotation({ withinDays: 7 });
    expect([-3, 7, 8, undefined].map((days) => mayRotate(alert("lifecycle", days), rotation))).toEqual([true, true, false, false]);
    expect(mayRotate(alert("lifecycle"), DEFAULT_ALERT_ROTATION)).toBe(true);
  });
});

describe("rotationKindOf", () => {
  it("groups the new kinds", () => {
    expect(rotationKindOf({ id: "change-1", category: "changes", personName: "Ann" })).toBe("changes");
    expect(rotationKindOf({ id: "document-credential-1", category: "documents", personName: "Ann" })).toBe("documents");
    expect(rotationKindOf({ id: "drafts-employee", category: "changes" })).toBe("approvals");
    expect(rotationKindOf({ id: "appraisals-waiting", category: "follow-up" })).toBe("approvals");
    expect(rotationKindOf({ id: "td4-due", category: "follow-up" })).toBe("payroll");
    expect(rotationKindOf({ id: "open-pay-run", category: "follow-up" })).toBe("payroll");
    expect(rotationKindOf({ id: "assets-in-repair", category: "assets" })).toBe("assets");
    expect(rotationKindOf({ id: "vacation-forfeiture", category: "personal" })).toBeNull();
    expect(rotationKindOf({ id: "lifecycle-unassigned", category: "lifecycle" })).toBeNull();
  });

  it("lets undated reminders take turns at any window", () => {
    const rotation = parseAlertRotation({ kinds: ["payroll"], withinDays: 7 });
    expect(mayRotate({ id: "open-pay-run", category: "follow-up" }, rotation)).toBe(true);
    expect(mayRotate({ id: "td4-due", category: "follow-up", dueInDays: 20 }, rotation)).toBe(false);
  });
});

describe("resolveAlertRotation", () => {
  it("prefers the person's choice, then the organisation's, then everything", () => {
    expect(resolveAlertRotation({ kinds: ["leave"], withinDays: 7 }, { kinds: ["probation"] })).toEqual({ kinds: ["leave"], withinDays: 7 });
    // The organisation's choice predates the later kinds, so those start on.
    expect(resolveAlertRotation(null, { kinds: ["probation"], withinDays: 14 })).toEqual({
      kinds: ["probation", "documents", "changes", "approvals", "payroll", "assets"],
      withinDays: 14,
    });
    expect(resolveAlertRotation({ kinds: ["probation"], withinDays: null }, { kinds: [] })).toEqual({ kinds: ["probation"], withinDays: null });
    expect(resolveAlertRotation(null, null)).toEqual(DEFAULT_ALERT_ROTATION);
  });
});

describe("describeAlertRotation", () => {
  it("says what was chosen in words", () => {
    expect(describeAlertRotation({ kinds: ["probation", "leave"], withinDays: 7 })).toBe("Probations ending, Leave to approve; within 7 days");
    expect(describeAlertRotation({ kinds: [], withinDays: null })).toBe("none");
  });
});
