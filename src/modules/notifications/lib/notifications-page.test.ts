import { describe, expect, it } from "vitest";

import { bellTotal, legacyInboxTarget, parseNotificationsView } from "@/src/modules/notifications/lib/notifications-page";

const q = (s: string) => new URLSearchParams(s);

describe("old /inbox links", () => {
  it("land on To do with the same view and item", () => {
    expect(legacyInboxTarget("/inbox", q(""))).toBe("/notifications");
    expect(legacyInboxTarget("/inbox", q("tab=waiting"))).toBe("/notifications?tab=waiting");
    expect(legacyInboxTarget("/inbox", q("item=leave%3Aabc%3A2&tab=todo&type=leave"))).toBe(
      "/notifications?tab=todo&type=leave&item=leave%3Aabc%3A2",
    );
  });

  it("move the preferences page and ignore other paths", () => {
    expect(legacyInboxTarget("/inbox/preferences", q(""))).toBe("/notifications/preferences");
    expect(legacyInboxTarget("/notifications", q(""))).toBeNull();
    expect(legacyInboxTarget("/inboxes", q(""))).toBeNull();
  });

  it("drop unknown query keys", () => {
    expect(legacyInboxTarget("/inbox", q("x=1&tab=done"))).toBe("/notifications?tab=done");
  });
});

describe("Notifications page", () => {
  it("opens To do unless asked for Notifications", () => {
    expect(parseNotificationsView(undefined)).toBe("todo");
    expect(parseNotificationsView("notifications")).toBe("notifications");
    expect(parseNotificationsView("other")).toBe("todo");
  });
});

describe("the bell count", () => {
  it("adds To do items to unread notifications", () => {
    expect(bellTotal({ unreadNotifications: 2, unreadNotificationUrls: ["/a", "/b"], todo: [{ href: "/payroll/runs/1" }] })).toBe(3);
  });

  it("counts an item once when a notification already announces it", () => {
    expect(
      bellTotal({
        unreadNotifications: 1,
        unreadNotificationUrls: ["/people/leave/9"],
        todo: [{ href: "/people/leave/9" }, { href: "/people/leave/10?x=1" }],
      }),
    ).toBe(2);
  });

  it("is zero when nothing waits", () => {
    expect(bellTotal({ unreadNotifications: 0, unreadNotificationUrls: [], todo: [] })).toBe(0);
  });
});
