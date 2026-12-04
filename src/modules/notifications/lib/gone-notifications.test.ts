import { describe, expect, it } from "vitest";

import { goneFromAvailability } from "@/src/modules/notifications/lib/gone-notifications";

describe("goneFromAvailability", () => {
  const available = new Map([
    ["EmployeeCase", new Set(["case-live"])],
    ["PayRun", new Set<string>()],
  ]);
  it("hides notifications whose case or pay run is gone", () => {
    expect(
      goneFromAvailability(
        [
          { notificationId: "n1", relatedType: "EmployeeCase", relatedId: "case-live" },
          { notificationId: "n2", relatedType: "EmployeeCase", relatedId: "case-deleted" },
          { notificationId: "n3", relatedType: "PayRun", relatedId: "run-deleted" },
        ],
        available,
      ),
    ).toEqual(["n2", "n3"]);
  });
  it("keeps notifications with no subject or a type it doesn't check", () => {
    expect(
      goneFromAvailability(
        [
          { notificationId: "n4", relatedType: null, relatedId: null },
          { notificationId: "n5", relatedType: "BACKUP_ALERT", relatedId: "2026-12-04-usb-missing" },
        ],
        available,
      ),
    ).toEqual([]);
  });
});
