import { describe, expect, it } from "vitest";

import { REGISTER_LEVEL_ACTIONS, simpleRegisterGrant, type RegisterGrantFacts } from "@/src/modules/assets/lib/asset-registers";
import { accessDay, coverDatesError, everyManagerLeaving, registerCover } from "@/src/modules/assets/lib/register-cover";

const grant = (over: Partial<RegisterGrantFacts> = {}): RegisterGrantFacts => ({
  actions: REGISTER_LEVEL_ACTIONS.MANAGE,
  organisationWide: false,
  categoryCodes: [],
  locationIds: [],
  managementGroupIds: ["ict"],
  departmentIds: [],
  effectiveUntil: new Date("2027-01-16T03:59:59.999Z"),
  delegatedFromGrantId: null,
  subjectKind: "user",
  ...over,
});

describe("cover on a register", () => {
  it("is Manage for one person with a last day, and never also a permanent manager", () => {
    expect(registerCover(grant())).toEqual({ groupId: "ict" });
    expect(simpleRegisterGrant(grant())).toBeNull();
    expect(registerCover(grant({ effectiveUntil: null }))).toBeNull();
    expect(registerCover(grant({ subjectKind: "department" }))).toBeNull();
    expect(registerCover(grant({ actions: REGISTER_LEVEL_ACTIONS.VIEW }))).toBeNull();
    expect(registerCover(grant({ locationIds: ["store"] }))).toBeNull();
  });
  it("checks the days", () => {
    expect(coverDatesError("2027-01-05", "2027-01-15", "2027-01-05")).toBeNull();
    expect(coverDatesError("2027-01-05", "2027-01-05", "2027-01-05")).toBeNull();
    expect(coverDatesError("", "2027-01-15", "2027-01-05")).toMatch(/first and last day/);
    expect(coverDatesError("2027-01-04", "2027-01-15", "2027-01-05")).toMatch(/before today/);
    expect(coverDatesError("2027-01-08", "2027-01-07", "2027-01-05")).toMatch(/before the first/);
    expect(coverDatesError("2027-01-05", "2028-06-01", "2027-01-05")).toMatch(/up to a year/);
  });
});

describe("everyone who manages a register is leaving", () => {
  it("speaks up only when nobody stays", () => {
    expect(everyManagerLeaving([])).toBeNull();
    expect(everyManagerLeaving([{ name: "A", lastDay: "2027-01-31" }, { name: "B", lastDay: null }])).toBeNull();
    expect(everyManagerLeaving([{ name: "A", lastDay: "2027-02-28" }, { name: "B", lastDay: "2027-01-31" }])).toEqual({ names: ["A", "B"], lastDay: "2027-02-28" });
  });
});

it("shows the last day that was chosen, whichever form it came from", () => {
  expect(accessDay("2027-01-09T03:59:59.999Z")).toBe("2027-01-08");
  expect(accessDay("2027-01-08T00:00:00.000Z")).toBe("2027-01-08");
});
