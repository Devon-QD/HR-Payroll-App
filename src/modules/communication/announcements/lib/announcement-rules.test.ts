import { describe, expect, it } from "vitest";

import {
  type AudienceCandidate,
  csvCell,
  dueAutoReminder,
  hasAcknowledged,
  nextAckBaseline,
  resolveAudience,
} from "./announcement-rules";

const base: AudienceCandidate = {
  userId: "u",
  isActive: true,
  employeeId: "e",
  workforceCategory: "EMPLOYEE",
  employmentStatus: "ACTIVE",
  isArchived: false,
  departmentId: "d1",
  locationId: "l1",
  roleIds: ["r1"],
};

describe("announcement audience", () => {
  const people: AudienceCandidate[] = [
    { ...base, userId: "staff" },
    { ...base, userId: "board", workforceCategory: "BOARD", departmentId: "d1", roleIds: ["r1"] },
    { ...base, userId: "other-dept", departmentId: "d2", locationId: "l2", roleIds: ["r2"] },
    { ...base, userId: "left", employmentStatus: "TERMINATED" },
    { ...base, userId: "inactive", isActive: false },
    { ...base, userId: "admin-no-employee", employeeId: null, workforceCategory: null, employmentStatus: null, departmentId: null, locationId: null, roleIds: ["r9"] },
  ];
  const ids = (list: AudienceCandidate[]) => list.map((p) => p.userId).sort();

  it("never includes Board members, whatever the audience", () => {
    for (const [kind, selected] of [
      ["ALL", []],
      ["DEPARTMENT", ["d1"]],
      ["LOCATION", ["l1"]],
      ["ROLE", ["r1"]],
    ] as const) {
      expect(ids(resolveAudience(people, kind, selected))).not.toContain("board");
    }
  });

  it("all staff: active staff and staff accounts, not former staff", () => {
    expect(ids(resolveAudience(people, "ALL", []))).toEqual(["admin-no-employee", "other-dept", "staff"]);
  });

  it("filters by department, location and role", () => {
    expect(ids(resolveAudience(people, "DEPARTMENT", ["d2"]))).toEqual(["other-dept"]);
    expect(ids(resolveAudience(people, "LOCATION", ["l1"]))).toEqual(["staff"]);
    expect(ids(resolveAudience(people, "ROLE", ["r9", "r2"]))).toEqual(["admin-no-employee", "other-dept"]);
  });
});

describe("acknowledgement versioning", () => {
  it("first publish sets the baseline; non-material edits keep it; material edits raise it", () => {
    let baseline = nextAckBaseline({ previousBaseline: null, publishingVersion: 1, materialChange: false, requiresAcknowledgement: true });
    expect(baseline).toBe(1);
    baseline = nextAckBaseline({ previousBaseline: baseline, publishingVersion: 2, materialChange: false, requiresAcknowledgement: true });
    expect(baseline).toBe(1);
    expect(hasAcknowledged([1], baseline)).toBe(true);
    baseline = nextAckBaseline({ previousBaseline: baseline, publishingVersion: 3, materialChange: true, requiresAcknowledgement: true });
    expect(baseline).toBe(3);
    expect(hasAcknowledged([1], baseline)).toBe(false);
    expect(hasAcknowledged([1, 3], baseline)).toBe(true);
  });

  it("no acknowledgement required: nothing counts as acknowledged", () => {
    expect(nextAckBaseline({ previousBaseline: null, publishingVersion: 1, materialChange: true, requiresAcknowledgement: false })).toBeNull();
    expect(hasAcknowledged([1], null)).toBe(false);
  });
});

describe("automatic reminders (day 3 and day 1)", () => {
  const deadline = new Date("2027-01-15T00:00:00Z");
  const at = (iso: string) => new Date(iso);
  it("sends day 3, then day 1, once each", () => {
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-11T09:00:00Z"), alreadySent: [] })).toBeNull();
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-12T09:00:00Z"), alreadySent: [] })).toBe("DAY_3");
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-12T18:00:00Z"), alreadySent: ["DAY_3"] })).toBeNull();
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-14T09:00:00Z"), alreadySent: ["DAY_3"] })).toBe("DAY_1");
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-14T20:00:00Z"), alreadySent: ["DAY_3", "DAY_1"] })).toBeNull();
  });
  it("past the deadline or no deadline: none", () => {
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-16T09:00:00Z"), alreadySent: [] })).toBeNull();
    expect(dueAutoReminder({ acknowledgeBy: null, asOf: at("2027-01-14T09:00:00Z"), alreadySent: [] })).toBeNull();
  });
  it("a missed day 3 is not sent after day 1 is due", () => {
    expect(dueAutoReminder({ acknowledgeBy: deadline, asOf: at("2027-01-14T09:00:00Z"), alreadySent: [] })).toBe("DAY_1");
  });
});

describe("CSV export", () => {
  it("quotes and neutralises formulas", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(null)).toBe("");
  });
});
