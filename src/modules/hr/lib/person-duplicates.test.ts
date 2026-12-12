import { describe, expect, it } from "vitest";

import { isSamePerson } from "@/src/modules/hr/lib/person-duplicates";

const ana = { firstName: "Ana", lastName: "Ramdass", hireDate: "2026-12-14", workforceCategory: "EMPLOYEE" };

describe("isSamePerson", () => {
  it("matches a second entry with the same email, even when other details were corrected", () => {
    expect(
      isSamePerson(
        { ...ana, personalEmail: "ana@example.com", birNumber: "123456789" },
        { ...ana, firstName: "Ana ", personalEmail: " ANA@example.com", birNumber: "123456780" },
      ),
    ).toBe(true);
  });

  it("matches on NIS, BIR or ID number, ignoring spaces and dashes", () => {
    const other = { firstName: "A.", lastName: "Ramdas" };
    expect(isSamePerson({ ...ana, nisNumber: "12-345 678" }, { ...other, nisNumber: "12345678" })).toBe(true);
    expect(isSamePerson({ ...ana, birNumber: "123 456" }, { ...other, birNumber: "123456" })).toBe(true);
    expect(
      isSamePerson({ ...ana, idType: "PASSPORT", idNumber: "TT12345" }, { ...other, idType: "PASSPORT", idNumber: "tt12345" }),
    ).toBe(true);
    expect(
      isSamePerson({ ...ana, idType: "PASSPORT", idNumber: "12345" }, { ...other, idType: "NATIONAL_ID", idNumber: "12345" }),
    ).toBe(false);
  });

  it("never matches on blanks or placeholders", () => {
    const other = { firstName: "Ben", lastName: "Ali" };
    for (const value of ["", "N/A", "TBD", "00000000"]) {
      expect(isSamePerson({ ...ana, nisNumber: value, birNumber: value }, { ...other, nisNumber: value, birNumber: value })).toBe(false);
    }
    expect(isSamePerson({}, {})).toBe(false);
  });

  it("matches the same name and date of birth", () => {
    expect(isSamePerson({ ...ana, dateOfBirth: "1990-01-02" }, { ...ana, hireDate: "", dateOfBirth: "1990-01-02" })).toBe(true);
    expect(isSamePerson({ ...ana, dateOfBirth: "1990-01-02" }, { ...ana, dateOfBirth: "1991-01-02" })).toBe(false);
  });

  it("matches a bare repeat, but lets a detail tell two namesakes apart", () => {
    expect(isSamePerson(ana, { ...ana })).toBe(true);
    expect(isSamePerson(ana, { ...ana, hireDate: "2027-02-01" })).toBe(false);
    expect(isSamePerson(ana, { ...ana, dateOfBirth: "1990-01-02" })).toBe(false);
    expect(isSamePerson(ana, { ...ana, personalEmail: "other@example.com" })).toBe(false);
    expect(isSamePerson(ana, { ...ana, middleName: "Marie" })).toBe(false);
  });

  it("keeps a Board entry apart from a staff one", () => {
    const withEmail = { ...ana, personalEmail: "ana@example.com" };
    expect(isSamePerson(withEmail, { ...withEmail, workforceCategory: "BOARD" })).toBe(false);
  });
});
