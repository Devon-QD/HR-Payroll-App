import { describe, expect, it } from "vitest";

import {
  BOARD_MEMBER_SEQUENCE_CODE,
  EMPLOYEE_SEQUENCE_CODE,
  employeeSequenceCodeFor,
  formatNewEmployeeNumber,
  numberingSequenceDescription,
} from "@/src/modules/hr/lib/employee-numbering";

describe("employeeSequenceCodeFor", () => {
  it("gives Board members their own sequence", () => {
    expect(employeeSequenceCodeFor("BOARD")).toBe(BOARD_MEMBER_SEQUENCE_CODE);
  });
  it("keeps staff, agents and contractors on the EMPLOYEE sequence", () => {
    for (const category of ["EMPLOYEE", "AGENT", "CONTRACTOR", null, undefined, ""]) {
      expect(employeeSequenceCodeFor(category)).toBe(EMPLOYEE_SEQUENCE_CODE);
    }
  });
});

describe("formatNewEmployeeNumber", () => {
  // Production: EMPLOYEE has no prefix and minimum length 1.
  const staff = { minimumLength: 1, prefix: null, suffix: null };
  const board = { minimumLength: 4, prefix: "BRD-", suffix: null };

  it("numbers the next staff member 23 after the renumbering (counter 22 → 23)", () => {
    expect(formatNewEmployeeNumber("EMPLOYEE", { ...staff, currentNumber: BigInt(23) })).toBe("23");
  });

  it("numbers the next Board member BRD-0030 (counter 29 → 30)", () => {
    expect(formatNewEmployeeNumber("BOARD", { ...board, currentNumber: BigInt(30) })).toBe("BRD-0030");
  });

  it("keeps the BRD- prefix and at least 4 digits even if Settings clears them", () => {
    expect(
      formatNewEmployeeNumber("BOARD", { currentNumber: 31, minimumLength: 1, prefix: "  ", suffix: null }),
    ).toBe("BRD-0031");
  });

  it("uses a Board prefix chosen in Settings", () => {
    expect(formatNewEmployeeNumber("BOARD", { ...board, prefix: "BD-", currentNumber: 7 })).toBe("BD-0007");
  });

  it("uses the EMPLOYEE prefix and padding when set (seeded systems)", () => {
    expect(
      formatNewEmployeeNumber("CONTRACTOR", { currentNumber: 12, minimumLength: 5, prefix: "EMP-", suffix: null }),
    ).toBe("EMP-00012");
  });
});

describe("numberingSequenceDescription", () => {
  it("explains the two person sequences in Settings", () => {
    expect(numberingSequenceDescription("EMPLOYEE")).toMatch(/Board members have their own/);
    expect(numberingSequenceDescription("BOARD_MEMBER")).toMatch(/Board members/);
    expect(numberingSequenceDescription("CONTRACT")).toBeNull();
  });
});
