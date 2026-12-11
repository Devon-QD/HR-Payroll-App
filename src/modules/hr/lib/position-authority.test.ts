import { describe, expect, it } from "vitest";

import {
  composePositionTitle,
  inferPositionAuthority,
  roleFromPosition,
} from "@/src/modules/hr/lib/position-authority";

describe("composePositionTitle", () => {
  it("prefixes junior and senior roles", () => {
    expect(composePositionTitle("JUNIOR", "ICT Officer")).toBe("Junior ICT Officer");
    expect(composePositionTitle("SENIOR", "ICT Officer")).toBe("Senior ICT Officer");
    expect(composePositionTitle("SENIOR", "Senior ICT Officer")).toBe(
      "Senior ICT Officer",
    );
  });

  it("uses the authority alone when a manager role is blank", () => {
    expect(composePositionTitle("MANAGER", "")).toBe("Manager");
    expect(composePositionTitle("GENERAL_MANAGER", "  ")).toBe("General Manager");
  });

  it("keeps a plain role when there is no authority title", () => {
    expect(composePositionTitle("NONE", "Clerical Assistant")).toBe(
      "Clerical Assistant",
    );
  });
});

describe("roleFromPosition", () => {
  it("strips the stored prefix so the role field stays the job", () => {
    expect(roleFromPosition("SENIOR", "Senior ICT Officer")).toBe("ICT Officer");
    expect(roleFromPosition("MANAGER", "Manager")).toBe("");
    expect(roleFromPosition("NONE", "Clerical Assistant")).toBe(
      "Clerical Assistant",
    );
  });
});

describe("inferPositionAuthority", () => {
  it("reads the level from an existing title", () => {
    expect(inferPositionAuthority("General Manager")).toBe("GENERAL_MANAGER");
    expect(inferPositionAuthority("Senior ICT Officer")).toBe("SENIOR");
    expect(inferPositionAuthority("Manager")).toBe("MANAGER");
    expect(inferPositionAuthority("ICT Officer")).toBe("NONE");
  });
});
