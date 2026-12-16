import { describe, expect, it } from "vitest";

import type { EmployeeDirectoryItem } from "@/src/modules/hr/data/get-employees";

import { buildPeopleDirectoryExportTable } from "./people-directory-export";

const person: EmployeeDirectoryItem = {
  id: "e1",
  employeeNumber: "17",
  firstName: "Jamie",
  middleName: null,
  lastName: "Brooks",
  preferredName: null,
  workEmail: "jamie@example.test",
  phone: null,
  workforceCategory: "EMPLOYEE",
  employmentStatus: "ON_LEAVE",
  employmentType: "PART_TIME",
  hireDate: "2026-06-15T00:00:00.000Z",
  contractEndDate: "2027-06-14T00:00:00.000Z",
  department: { id: "d1", name: "Legal" },
  position: { id: "p1", title: "Manager" },
};

describe("buildPeopleDirectoryExportTable", () => {
  it("lists each person with plain labels and dates", () => {
    const table = buildPeopleDirectoryExportTable([person], { view: "people" }, "2026-12-16");
    expect(table.title).toBe("People directory");
    expect(table.rows[0]).toMatchObject({
      employeeNumber: "17",
      name: "Jamie Brooks",
      department: "Legal",
      employmentType: "Part time",
      status: "On leave",
      hireDate: "2026-06-15",
      contractEndDate: "2027-06-14",
    });
  });

  it("names former staff and keeps no number for Board members", () => {
    const table = buildPeopleDirectoryExportTable(
      [{ ...person, workforceCategory: "BOARD", employmentStatus: "TERMINATED", contractEndDate: null }],
      { view: "former", query: "Brooks" },
      "2026-12-16",
    );
    expect(table.title).toBe("Former staff");
    expect(table.rows[0]).toMatchObject({ employeeNumber: "", status: "Left", contractEndDate: "" });
    expect(table.metadata).toContainEqual({ label: "Search", value: "Brooks" });
  });
});
