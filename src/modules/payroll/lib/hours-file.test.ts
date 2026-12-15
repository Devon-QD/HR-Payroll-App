import { describe, expect, it } from "vitest";

import { dayFromHeading, parseHoursCell, readHoursTable } from "@/src/modules/payroll/lib/hours-file";

describe("hours from a spreadsheet", () => {
  it("reads hours as people type them", () => {
    expect(parseHoursCell("")).toBe(0);
    expect(parseHoursCell("7.5")).toBe(7.5);
    expect(parseHoursCell("7,5")).toBe(7.5);
    expect(parseHoursCell("7:45")).toBe(7.75);
    expect(parseHoursCell("8h")).toBeNull();
    expect(parseHoursCell("7:75")).toBeNull();
  });

  it("knows a day column from its heading", () => {
    expect(dayFromHeading("2027-01-04", "2027-01")).toBe("2027-01-04");
    expect(dayFromHeading("04/01/2027", "2027-01")).toBe("2027-01-04");
    expect(dayFromHeading("Mon 4 Jan", "2027-01")).toBe("2027-01-04");
    expect(dayFromHeading("4", "2027-01")).toBe("2027-01-04");
    expect(dayFromHeading("31", "2027-02")).toBeNull();
    expect(dayFromHeading("2027-02-01", "2027-01")).toBe("OTHER_MONTH");
    expect(dayFromHeading("Name", "2027-01")).toBeNull();
    expect(dayFromHeading("Total hours", "2027-01")).toBeNull();
    expect(dayFromHeading("Week 1", "2027-01")).toBeNull();
  });

  it("reads the grid: one row per person", () => {
    const read = readHoursTable(
      [
        ["Employee number", "Name", "Fri 1 Jan", "Mon 4 Jan", "Total"],
        ["12", "Riley Hart", "", "8", "8"],
        ["23", "Rowan Cruz", "6", "7:30", "13.5"],
        ["", "", "", "", ""],
      ],
      "2027-01",
    );
    expect(read.layout).toBe("grid");
    expect(read.errors).toEqual([]);
    expect(read.people.map((person) => [person.number, person.line, Object.fromEntries(person.days)])).toEqual([
      ["12", 2, { "2027-01-01": 0, "2027-01-04": 8 }],
      ["23", 3, { "2027-01-01": 6, "2027-01-04": 7.5 }],
    ]);
  });

  it("reads a list: one row per person per day", () => {
    const read = readHoursTable(
      [
        ["Employee No", "Date", "Hours"],
        ["12", "04/01/2027", "8"],
        ["12", "2027-01-05", "9.25"],
        ["23", "05/02/2027", "8"],
        ["12", "2027-01-05", "4"],
        ["", "2027-01-06", "8"],
      ],
      "2027-01",
    );
    expect(read.layout).toBe("list");
    expect(Object.fromEntries(read.people[0]!.days)).toEqual({ "2027-01-04": 8, "2027-01-05": 9.25 });
    expect(read.errors).toEqual([
      { line: 4, message: "2027-02-05 is not in this month.", number: "23" },
      { line: 5, message: "12 has 2027-01-05 more than once.", number: "12" },
      { line: 6, message: "No employee number." },
    ]);
  });

  it("names what is wrong with the file", () => {
    expect(readHoursTable([["Name", "1"]], "2027-01").errors[0]!.message).toMatch(/Employee number/);
    expect(readHoursTable([["Employee number", "Name"]], "2027-01").errors[0]!.message).toMatch(/No day columns/);
    const twice = readHoursTable([["Employee number", "4"], ["12", "8"], ["12", "8"]], "2027-01");
    expect(twice.errors).toEqual([{ line: 3, message: "12 is on more than one row.", number: "12" }]);
    const bad = readHoursTable([["Employee number", "4"], ["12", "eight"]], "2027-01");
    expect(bad.errors).toEqual([{ line: 2, message: '"eight" is not a number of hours.', number: "12" }]);
  });
});
