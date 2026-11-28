import { describe, expect, it } from "vitest";

import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import type { UserNotificationRecord } from "@/src/modules/notifications/data/get-user-notifications";

import {
  mapNeedsYouToAttentionItem,
  mapNotificationToAttentionItem,
  mergeAttentionItems,
  normalizeAttentionHref,
  notificationIdsCoveredByOperational,
  safeAttentionHref,
} from "./map-attention-items";

function needsYou(
  partial: Partial<NeedsYouAction> & Pick<NeedsYouAction, "id" | "title">,
): NeedsYouAction {
  return {
    reason: "reason",
    href: "/people/leave/1",
    urgency: "high",
    category: "leave",
    ...partial,
  };
}

function notification(
  partial: Partial<UserNotificationRecord> &
    Pick<UserNotificationRecord, "notificationId" | "title">,
): UserNotificationRecord {
  return {
    recipientId: partial.notificationId,
    message: "body",
    severity: "WARNING",
    moduleKey: "hr",
    actionUrl: null,
    relatedType: null,
    relatedId: null,
    status: "UNREAD",
    readAt: null,
    createdAt: "2026-11-27T12:00:00.000Z",
    expiresAt: null,
    ...partial,
  };
}

describe("safeAttentionHref", () => {
  it("accepts internal paths only", () => {
    expect(safeAttentionHref("/people/leave")).toBe("/people/leave");
    expect(safeAttentionHref("//evil.example")).toBeNull();
    expect(safeAttentionHref("https://evil.example")).toBeNull();
    expect(safeAttentionHref(null)).toBeNull();
  });
});

describe("normalizeAttentionHref", () => {
  it("strips trailing slashes and sorts query keys", () => {
    expect(normalizeAttentionHref("/assets/?warranty=90&loan=overdue")).toBe(
      "/assets?loan=overdue&warranty=90",
    );
    expect(normalizeAttentionHref("/assets/")).toBe("/assets");
  });
});

describe("mergeAttentionItems", () => {
  it("dedupes notifications that deep-link to the same Needs you href", () => {
    const operational = [
      mapNeedsYouToAttentionItem(
        needsYou({
          id: "leave-1",
          title: "Approve leave",
          href: "/people/leave/abc",
        }),
      ),
    ];
    const notifications = [
      mapNotificationToAttentionItem(
        notification({
          notificationId: "n1",
          title: "Leave waiting",
          actionUrl: "/people/leave/abc",
        }),
      ),
      mapNotificationToAttentionItem(
        notification({
          notificationId: "n2",
          title: "Payroll note",
          actionUrl: "/payroll",
          severity: "INFORMATION",
        }),
      ),
    ];

    const merged = mergeAttentionItems(operational, notifications);
    expect(merged.map((item) => item.id)).toEqual([
      "op:leave-1",
      "notif:n2",
    ]);
  });

  it("keeps notifications without href", () => {
    const operational = [
      mapNeedsYouToAttentionItem(
        needsYou({ id: "assets-warranty", title: "Warranties", href: "/assets?warranty=90" }),
      ),
    ];
    const notifications = [
      mapNotificationToAttentionItem(
        notification({
          notificationId: "n3",
          title: "FYI",
          actionUrl: null,
        }),
      ),
    ];
    expect(mergeAttentionItems(operational, notifications)).toHaveLength(2);
  });
});

describe("notificationIdsCoveredByOperational", () => {
  it("returns covered notification ids", () => {
    const operational = [
      mapNeedsYouToAttentionItem(
        needsYou({
          id: "assets-overdue-loans",
          title: "Overdue",
          href: "/assets?loan=overdue",
        }),
      ),
    ];
    const notifications = [
      mapNotificationToAttentionItem(
        notification({
          notificationId: "loan-1",
          title: "Loan overdue",
          actionUrl: "/assets?loan=overdue",
        }),
      ),
      mapNotificationToAttentionItem(
        notification({
          notificationId: "other",
          title: "Other",
          actionUrl: "/me",
        }),
      ),
    ];
    expect(
      [...notificationIdsCoveredByOperational(operational, notifications)],
    ).toEqual(["loan-1"]);
  });
});
