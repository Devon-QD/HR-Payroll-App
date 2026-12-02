import { describe, expect, it } from "vitest";

import {
  contractLengthLabel,
  enumSentence,
  missingEmployeeDetails,
  type MissingDetailsInput,
} from "./employee-overview-facts";

const complete: MissingDetailsInput = {
  workEmail: "riley@example.com",
  phone: "786-8622",
  personalEmail: "riley.chen@example.com",
  address: "14 Example Avenue",
  dateOfBirth: "1985-05-03",
  preferredName: "Riley",
  emergencyContactName: "Sam",
  emergencyContactPhone: "555-0100",
  nisNumber: "12345849",
  birNumber: "100026-2",
  idNumber: "19850503005",
  workforceCategory: "EMPLOYEE",
};

describe("missingEmployeeDetails", () => {
  it("is empty for a complete record", () => {
    expect(missingEmployeeDetails(complete)).toEqual([]);
  });

  it("lists the mock-up's three gaps in reading order", () => {
    expect(
      missingEmployeeDetails({
        ...complete,
        workEmail: null,
        preferredName: " ",
        emergencyContactName: null,
        emergencyContactPhone: null,
      }),
    ).toEqual(["work email", "preferred name", "emergency contact"]);
  });

  it("counts an emergency contact with only a phone as present", () => {
    expect(
      missingEmployeeDetails({ ...complete, emergencyContactName: null }),
    ).toEqual([]);
  });

  it("does not ask board members for HR-only details", () => {
    expect(
      missingEmployeeDetails({
        ...complete,
        workforceCategory: "BOARD",
        preferredName: null,
        emergencyContactName: null,
        emergencyContactPhone: null,
        nisNumber: null,
      }),
    ).toEqual(["NIS number"]);
  });
});

describe("contractLengthLabel", () => {
  it("reads an inclusive three-year term as 3 years", () => {
    expect(contractLengthLabel("2026-07-01", "2029-06-30")).toBe("3 years");
  });
  it("reads a one-year term", () => {
    expect(contractLengthLabel("2026-01-01", "2026-12-31")).toBe("1 year");
  });
  it("uses months for part years", () => {
    expect(contractLengthLabel("2026-07-01", "2027-12-31")).toBe("18 months");
  });
  it("uses days for very short terms", () => {
    expect(contractLengthLabel("2026-07-01", "2026-07-10")).toBe("10 days");
  });
  it("is null for open-ended or invalid terms", () => {
    expect(contractLengthLabel("2026-07-01", null)).toBeNull();
    expect(contractLengthLabel("2026-07-01", "2026-06-01")).toBeNull();
  });
});

describe("enumSentence", () => {
  it("sentence-cases enum values", () => {
    expect(enumSentence("PART_TIME")).toBe("Part-time");
    expect(enumSentence("FIXED_TERM")).toBe("Fixed-term");
    expect(enumSentence("ON_LEAVE")).toBe("On leave");
    expect(enumSentence("PERMANENT")).toBe("Permanent");
  });
});
