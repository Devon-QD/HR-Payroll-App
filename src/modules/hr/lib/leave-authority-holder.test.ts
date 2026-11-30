import { describe, expect, it } from "vitest";

import {
  pickLeaveAuthorityHolder,
  resolveLeaveAuthorityAlongReportingLine,
  type LeaveAuthoritySeat,
} from "@/src/modules/hr/lib/leave-authority-holder";

function seat(
  partial: Partial<LeaveAuthoritySeat> &
    Pick<LeaveAuthoritySeat, "positionId" | "positionTitle">,
): LeaveAuthoritySeat {
  return {
    reportsToPositionId: null,
    chartGroup: null,
    candidates: [],
    ...partial,
  };
}

describe("pickLeaveAuthorityHolder", () => {
  it("prefers acting ACTIVE holder with a user", () => {
    const holder = pickLeaveAuthorityHolder([
      {
        isActing: false,
        employeeId: "e1",
        employeeName: "Primary",
        employmentStatus: "ACTIVE",
        userId: "u1",
        userEmail: "a@x",
        userName: "Primary",
      },
      {
        isActing: true,
        employeeId: "e2",
        employeeName: "Acting",
        employmentStatus: "ACTIVE",
        userId: "u2",
        userEmail: "b@x",
        userName: "Acting",
      },
    ]);
    expect(holder?.employeeId).toBe("e2");
  });

  it("skips ON_LEAVE even with a user", () => {
    const holder = pickLeaveAuthorityHolder([
      {
        isActing: false,
        employeeId: "e1",
        employeeName: "Away",
        employmentStatus: "ON_LEAVE",
        userId: "u1",
        userEmail: "a@x",
        userName: "Away",
      },
    ]);
    expect(holder).toBeNull();
  });
});

describe("resolveLeaveAuthorityAlongReportingLine", () => {
  it("escalates past vacant and governance seats", () => {
    const seats = new Map<string, LeaveAuthoritySeat>([
      [
        "vacant",
        seat({
          positionId: "vacant",
          positionTitle: "Vacant Mgr",
          reportsToPositionId: "board-chair",
          candidates: [],
        }),
      ],
      [
        "board-chair",
        seat({
          positionId: "board-chair",
          positionTitle: "Chairman",
          chartGroup: "GOVERNANCE",
          reportsToPositionId: "gm",
          candidates: [
            {
              isActing: false,
              employeeId: "b1",
              employeeName: "Chair",
              employmentStatus: "ACTIVE",
              userId: "ub",
              userEmail: "b@x",
              userName: "Chair",
            },
          ],
        }),
      ],
      [
        "gm",
        seat({
          positionId: "gm",
          positionTitle: "GM",
          candidates: [
            {
              isActing: false,
              employeeId: "g1",
              employeeName: "GM Person",
              employmentStatus: "ACTIVE",
              userId: "ug",
              userEmail: "g@x",
              userName: "GM Person",
            },
          ],
        }),
      ],
    ]);

    const resolved = resolveLeaveAuthorityAlongReportingLine({
      startSeatId: "vacant",
      seatsById: seats,
    });

    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.seat.positionId).toBe("gm");
      expect(resolved.escalated).toBe(true);
      expect(resolved.hopsEscalated).toBeGreaterThan(0);
    }
  });
});
