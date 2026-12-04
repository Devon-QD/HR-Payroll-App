import { describe, expect, it } from "vitest";

import {
  canAppeal,
  canDeleteCase,
  canRecordOutcome,
  caseRole,
  formatCaseNumber,
  isLiveWarning,
  nextCaseSequence,
  nextStages,
  validateNewCase,
  warningExpiry,
} from "@/src/modules/cases/lib/case-rules";

describe("case numbers", () => {
  it("formats and continues the sequence", () => {
    expect(formatCaseNumber(7)).toBe("CASE-00007");
    expect(nextCaseSequence(["CASE-00002", "CASE-00010", "junk"])).toBe(11);
    expect(nextCaseSequence([])).toBe(1);
  });
});

describe("warnings", () => {
  it("expire after 6 or 12 months, clamped to the month end", () => {
    expect(warningExpiry("VERBAL_WARNING", "2026-12-04")).toBe("2027-06-04");
    expect(warningExpiry("FINAL_WRITTEN_WARNING", "2026-12-04")).toBe("2027-12-04");
    expect(warningExpiry("FIRST_WRITTEN_WARNING", "2026-08-31")).toBe("2027-02-28");
    expect(warningExpiry("NO_ACTION", "2026-12-04")).toBeNull();
  });

  it("are live until expiry, unless overturned on appeal", () => {
    const warning = { outcome: "FIRST_WRITTEN_WARNING" as const, warningExpiresOn: "2027-06-04", appealResult: null, stage: "CLOSED" as const };
    expect(isLiveWarning(warning, "2027-06-03")).toBe(true);
    expect(isLiveWarning(warning, "2027-06-04")).toBe(false);
    expect(isLiveWarning({ ...warning, appealResult: "OVERTURNED" }, "2027-01-01")).toBe(false);
    expect(isLiveWarning({ ...warning, outcome: "NO_ACTION" }, "2027-01-01")).toBe(false);
  });
});

describe("stages", () => {
  it("moves forward and allows withdrawal while open", () => {
    expect(nextStages("REPORTED")).toEqual(["INVESTIGATION", "HEARING", "WITHDRAWN"]);
    expect(nextStages("OUTCOME")).toEqual(["CLOSED"]);
    expect(nextStages("CLOSED")).toEqual([]);
    expect(canRecordOutcome("HEARING")).toBe(true);
    expect(canRecordOutcome("OUTCOME")).toBe(false);
  });

  it("allows an appeal within 14 days of an adverse outcome", () => {
    const decided = { stage: "OUTCOME" as const, outcome: "FIRST_WRITTEN_WARNING" as const, outcomeAt: "2026-12-04T10:00:00.000Z" };
    expect(canAppeal(decided, "2026-12-18")).toBe(true);
    expect(canAppeal(decided, "2026-12-19")).toBe(false);
    expect(canAppeal({ ...decided, outcome: "NO_ACTION" }, "2026-12-05")).toBe(false);
    expect(canAppeal({ ...decided, outcome: "UPHELD" }, "2026-12-05")).toBe(false);
    expect(canAppeal({ ...decided, outcome: "NOT_UPHELD" }, "2026-12-05")).toBe(true);
    expect(canAppeal({ ...decided, stage: "CLOSED" }, "2026-12-05")).toBe(false);
  });
});

describe("who sees a case", () => {
  const disciplinary = { type: "DISCIPLINARY" as const, employeeId: "e1", respondentEmployeeId: null, employeeNotifiedAt: null };
  const grievance = { type: "GRIEVANCE" as const, employeeId: "e1", respondentEmployeeId: "e2", employeeNotifiedAt: null };

  it("HR manages cases they are not part of", () => {
    expect(caseRole(disciplinary, { employeeId: "hr", canManage: true })).toBe("manager");
    expect(caseRole(grievance, { employeeId: null, canManage: true })).toBe("manager");
  });

  it("an HR officer who is a party sees only what an employee would", () => {
    expect(caseRole(disciplinary, { employeeId: "e1", canManage: true })).toBeNull();
    expect(caseRole({ ...disciplinary, employeeNotifiedAt: "2026-12-04" }, { employeeId: "e1", canManage: true })).toBe("employee");
    expect(caseRole(grievance, { employeeId: "e2", canManage: true })).toBeNull();
  });

  it("the employee sees a disciplinary case once told, and always their own grievance", () => {
    expect(caseRole(disciplinary, { employeeId: "e1", canManage: false })).toBeNull();
    expect(caseRole({ ...disciplinary, employeeNotifiedAt: "2026-12-04" }, { employeeId: "e1", canManage: false })).toBe("employee");
    expect(caseRole(grievance, { employeeId: "e1", canManage: false })).toBe("employee");
  });

  it("the person a grievance is about never sees it, nor does anyone else", () => {
    expect(caseRole(grievance, { employeeId: "e2", canManage: false })).toBeNull();
    expect(caseRole(grievance, { employeeId: "e9", canManage: false })).toBeNull();
  });
});

describe("new case form", () => {
  const ok = {
    type: "DISCIPLINARY",
    employeeId: "e1",
    category: "Conduct",
    severity: "MINOR",
    summary: "Late to site three times",
    details: "Arrived after 9:30 on three days this month.",
    incidentDate: "2026-12-01",
    today: "2026-12-04",
  };
  it("accepts a valid case", () => {
    expect(validateNewCase(ok)).toEqual([]);
    expect(validateNewCase({ ...ok, type: "GRIEVANCE", category: "Pay or benefits", severity: "" })).toEqual([]);
  });
  it("needs a type, category, severity for disciplinary, details and a past date", () => {
    expect(validateNewCase({ ...ok, type: "OTHER" })).toEqual(["Choose disciplinary or grievance."]);
    expect(validateNewCase({ ...ok, category: "Pay or benefits" })[0]).toMatch(/category/);
    expect(validateNewCase({ ...ok, severity: "" })[0]).toMatch(/serious/);
    expect(validateNewCase({ ...ok, details: "late" })[0]).toMatch(/Describe/);
    expect(validateNewCase({ ...ok, incidentDate: "2026-12-05" })[0]).toMatch(/future/);
  });
});

describe("canDeleteCase", () => {
  it("lets the HR handler side delete any case", () => {
    expect(canDeleteCase("manager", { userId: "hr", canManage: true }, "someone")).toBe(true);
  });
  it("lets an HR officer delete a case they raised about themselves", () => {
    expect(canDeleteCase("employee", { userId: "kathy", canManage: true }, "kathy")).toBe(true);
  });
  it("never lets an employee without case access delete, even their own", () => {
    expect(canDeleteCase("employee", { userId: "emp", canManage: false }, "emp")).toBe(false);
  });
  it("doesn't let an HR officer delete their own case raised by someone else", () => {
    expect(canDeleteCase("employee", { userId: "kathy", canManage: true }, "other")).toBe(false);
    expect(canDeleteCase("employee", { userId: "kathy", canManage: true }, null)).toBe(false);
  });
});
