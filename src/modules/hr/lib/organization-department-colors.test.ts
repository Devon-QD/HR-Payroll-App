import { describe, expect, it } from "vitest";

import {
  buildChartColorLegend,
  classifyChartRoleBand,
  getChartPositionColor,
} from "@/src/modules/hr/lib/organization-department-colors";

describe("classifyChartRoleBand", () => {
  it("classifies Board / governance first", () => {
    expect(
      classifyChartRoleBand({
        title: "Chairman",
        chartGroup: "GOVERNANCE",
      }),
    ).toBe("BOARD");
    expect(
      classifyChartRoleBand({
        title: "Board of Directors",
        isChartUnit: true,
      }),
    ).toBe("BOARD");
  });

  it("classifies BOA from abbreviation or full title", () => {
    expect(
      classifyChartRoleBand({ title: "Business Operation Assistant" }),
    ).toBe("BOA");
    expect(
      classifyChartRoleBand({ title: "Business Operations Assistant" }),
    ).toBe("BOA");
    expect(classifyChartRoleBand({ title: "BOA" })).toBe("BOA");
  });

  it("classifies Manager titles including General / Project Manager", () => {
    expect(
      classifyChartRoleBand({ title: "Manager Finance and Administration" }),
    ).toBe("MANAGER");
    expect(classifyChartRoleBand({ title: "General Manager" })).toBe(
      "MANAGER",
    );
    expect(classifyChartRoleBand({ title: "Project Manager" })).toBe(
      "MANAGER",
    );
    expect(
      classifyChartRoleBand({ title: "Manager , Project and Construction" }),
    ).toBe("MANAGER");
  });

  it("classifies Senior titles and prefers Manager when both match", () => {
    expect(classifyChartRoleBand({ title: "Senior ICT Officer" })).toBe(
      "SENIOR",
    );
    expect(
      classifyChartRoleBand({ title: "Senior Human Resource Officer" }),
    ).toBe("SENIOR");
    expect(classifyChartRoleBand({ title: "Senior Manager" })).toBe(
      "MANAGER",
    );
  });

  it("ignores systemRoleCode for band classification", () => {
    expect(
      classifyChartRoleBand({
        title: "Clerical Assistant",
        systemRoleCode: "LEAVE_APPROVER",
      }),
    ).toBe("OTHER");
  });

  it("assigns OTHER for remaining titles", () => {
    expect(classifyChartRoleBand({ title: "Administrative Assistant" })).toBe(
      "OTHER",
    );
    expect(classifyChartRoleBand({ title: "Custodian" })).toBe("OTHER");
  });
});

describe("getChartPositionColor / legend", () => {
  it("uses fixed colors for Manager / Senior / BOA bands", () => {
    const manager = getChartPositionColor({
      title: "Manager Procurement",
    });
    const senior = getChartPositionColor({ title: "Senior ICT Officer" });
    const boa = getChartPositionColor({
      title: "Business Operation Assistant",
    });

    expect(manager.accent).not.toBe(senior.accent);
    expect(manager.accent).not.toBe(boa.accent);
    expect(senior.accent).not.toBe(boa.accent);

    expect(
      getChartPositionColor({ title: "General Manager" }).accent,
    ).toBe(manager.accent);
    expect(
      getChartPositionColor({ title: "Senior Human Resource Officer" }).accent,
    ).toBe(senior.accent);
  });

  it("gives OTHER titles distinct colors from each other and from bands", () => {
    const manager = getChartPositionColor({ title: "Manager Procurement" });
    const clerk = getChartPositionColor({ title: "Clerical Assistant" });
    const admin = getChartPositionColor({
      title: "Administrative Assistant",
    });
    const custodian = getChartPositionColor({ title: "Custodian" });

    expect(clerk.accent).not.toBe(manager.accent);
    expect(new Set([clerk.accent, admin.accent, custodian.accent]).size).toBe(
      3,
    );
  });

  it("builds a band-primary legend with OTHER titles listed", () => {
    const legend = buildChartColorLegend([
      { title: "Board of Directors", isChartUnit: true },
      { title: "Manager Procurement" },
      { title: "Senior ICT Officer" },
      { title: "Business Operation Assistant" },
      { title: "Clerical Assistant" },
      { title: "Custodian" },
    ]);

    expect(legend.map((entry) => entry.label)).toEqual([
      "Board / governance",
      "Manager",
      "Senior",
      "BOA",
      "Clerical Assistant",
      "Custodian",
    ]);
    expect(legend.filter((entry) => entry.kind === "band")).toHaveLength(4);
  });
});
