import { describe, expect, it } from "vitest";

import { matchJobDescriptionPosition } from "@/src/modules/hr/lib/match-job-description-position";

const positions = [
  {
    id: "ict",
    title: "Senior ICT Officer",
    departmentId: "fa",
    departmentName: "Finance and Administration",
  },
  {
    id: "manager-fa",
    title: "Manager",
    departmentId: "fa",
    departmentName: "Finance and Administration",
  },
  {
    id: "manager-proj",
    title: "Manager",
    departmentId: "pm",
    departmentName: "Project Management",
  },
];

describe("matchJobDescriptionPosition", () => {
  it("matches an exact position title", () => {
    expect(
      matchJobDescriptionPosition(positions, {
        jobTitle: "Senior ICT Officer",
        departmentName: "Finance and Administration",
      })?.id,
    ).toBe("ict");
  });

  it("uses the department when the same title exists twice", () => {
    expect(
      matchJobDescriptionPosition(positions, {
        jobTitle: "Manager, Finance and Administration",
        departmentName: "Finance and Administration",
      })?.id,
    ).toBe("manager-fa");
  });

  it("returns null when two equally likely positions remain", () => {
    expect(
      matchJobDescriptionPosition(positions, {
        jobTitle: "Manager",
        departmentName: null,
      }),
    ).toBeNull();
  });

  it("matches an existing job-description title on a shorter position name", () => {
    expect(
      matchJobDescriptionPosition(
        [
          {
            ...positions[1],
            currentJobDescriptionTitle: "Manager, Finance and Administration",
          },
        ],
        {
          jobTitle: "Manager, Finance and Administration",
          departmentName: "Finance and Administration",
        },
      )?.id,
    ).toBe("manager-fa");
  });

  it("matches a BOA I catalog title to a shorter contract stub title", () => {
    expect(
      matchJobDescriptionPosition(
        [
          {
            id: "boa",
            title: "Business Operations Assistant I (BOA I)",
            departmentId: "exec",
            departmentName: "Executive Office / Administration",
          },
        ],
        {
          jobTitle: "Business Operation Assistant",
          departmentName: null,
        },
      )?.id,
    ).toBe("boa");
  });

  it("matches Senior HR singular and plural titles", () => {
    expect(
      matchJobDescriptionPosition(
        [
          {
            id: "shr",
            title: "Senior Human Resources Officer",
            departmentId: "hr",
            departmentName: "Human Resource",
          },
        ],
        {
          jobTitle: "Senior Human Resource Officer",
          departmentName: null,
        },
      )?.id,
    ).toBe("shr");
  });

  it("matches Manager Projects and Construction to a Project singular stub", () => {
    expect(
      matchJobDescriptionPosition(
        [
          {
            id: "mpc",
            title: "Manager Projects and Construction",
            departmentId: "unassigned",
            departmentName: "Unassigned",
          },
        ],
        {
          jobTitle: "Manager , Project and Construction",
          departmentName: null,
        },
      )?.id,
    ).toBe("mpc");
  });
});
