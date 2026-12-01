import { describe, expect, it } from "vitest";

import {
  planPositionRoleSync,
  positionRoleIdsToRevoke,
} from "@/src/modules/auth/lib/position-role-sync";

describe("planPositionRoleSync", () => {
  it("never plans SYSTEM_ADMINISTRATOR from a position", () => {
    expect(
      planPositionRoleSync({
        systemRoleCode: "SYSTEM_ADMINISTRATOR",
        hasDirectReports: false,
      }),
    ).toEqual({ desiredCodes: [] });
  });

  it("grants Supervisor (plus legacy Leave Approver while it is active) from direct reports or an explicit code", () => {
    for (const systemRoleCode of [null, "LEAVE_APPROVER", "SUPERVISOR"]) {
      expect(
        planPositionRoleSync({
          systemRoleCode,
          hasDirectReports: systemRoleCode === null,
        }).desiredCodes.sort(),
      ).toEqual(["LEAVE_APPROVER", "SUPERVISOR"]);
    }
  });

  it("grants allowlisted elevated roles", () => {
    expect(
      planPositionRoleSync({
        systemRoleCode: "HR_ADMINISTRATOR",
        hasDirectReports: false,
      }),
    ).toEqual({ desiredCodes: ["HR_ADMINISTRATOR"] });
  });
});

describe("positionRoleIdsToRevoke", () => {
  it("revokes by id set, not reason strings", () => {
    expect(
      positionRoleIdsToRevoke({
        activePositionRoleIds: ["a", "b", "c"],
        keepRoleIds: ["b"],
      }),
    ).toEqual(["a", "c"]);
  });
});
