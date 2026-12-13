import { describe, expect, it } from "vitest";

import { MAX_PEOPLE, readPeopleFile } from "./people-import";

const HEAD = "First name,Surname,Type,Date hired,DOB,Department,ID type";
const read = (...rows: string[]) => readPeopleFile([HEAD, ...rows].join("\n"), null);

describe("reading a file of people", () => {
  it("knows the usual headings and turns choices and dates into what the record uses", () => {
    const { people, problem } = read("Ana,Reid,Part-time,03/02/2019,,Stores,Driver's Permit");
    expect(problem).toBeNull();
    expect(people[0]).toMatchObject({
      line: 2, department: "Stores", problems: [],
      payload: { registrationMethod: "BULK", employmentType: "PART_TIME", hireDate: "2019-02-03", idType: "DRIVERS_PERMIT", employmentStatus: "ACTIVE", workforceCategory: "EMPLOYEE" },
    });
    // A blank is left out, not filled in.
    expect(people[0]!.payload).not.toHaveProperty("dateOfBirth");
  });
  it("names what is wrong on each line", () => {
    const { people } = read("Ana,Reid,Boss,31/02/2019,,,", "Ben,Reid,Permanent,,,,");
    expect(people[0]!.problems).toEqual(['Employment type: "Boss" is not one of the choices.', 'Hire date: "31/02/2019" is not a date. Use DD/MM/YYYY.']);
    expect(people[1]!.problems).toEqual(["Hire date is missing."]);
  });
  it("won't guess a needed column or read too many people", () => {
    expect(readPeopleFile("First name,Surname\nAna,Reid", null).problem).toContain("Employment type, Hire date");
    expect(read(...Array.from({ length: MAX_PEOPLE + 1 }, () => "A,B,Permanent,2019-01-01,,,")).problem).toContain("at most");
  });
});
