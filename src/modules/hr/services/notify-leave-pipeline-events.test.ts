import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock(
  "@/src/modules/notifications/services/create-system-notification",
  () => ({ createSystemNotification: vi.fn() }),
);
vi.mock(
  "@/src/modules/notifications/lib/resolve-notification-recipients",
  () => ({ resolveRecipientsByPermission: vi.fn() }),
);

import { rejectedRouteUserIds } from "@/src/modules/hr/services/notify-leave-pipeline-events";

describe("rejectedRouteUserIds", () => {
  it("tells earlier approvers and the on-behalf submitter", () => {
    expect(
      rejectedRouteUserIds({
        approverUserIds: ["supervisor", null, "supervisor"],
        createdByUserId: "clerk",
        employeeUserId: "employee",
        decidedByUserId: "hr",
      }).sort(),
    ).toEqual(["clerk", "supervisor"]);
  });

  it("leaves out the employee and the person who rejected", () => {
    expect(
      rejectedRouteUserIds({
        approverUserIds: ["hr"],
        createdByUserId: "employee",
        employeeUserId: "employee",
        decidedByUserId: "hr",
      }),
    ).toEqual([]);
  });
});
