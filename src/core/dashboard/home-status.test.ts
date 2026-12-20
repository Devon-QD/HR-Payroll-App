import { describe, expect, it } from "vitest";

import { homeStatusTone } from "./home-status";

describe("homeStatusTone", () => {
  it("is red when any item is late", () => {
    expect(homeStatusTone({ dueInDays: [4, -1, undefined], attentionTotal: 3, unreadAlertCount: 0 })).toBe("overdue");
  });

  it("is yellow when items or unread alerts are waiting but none is late", () => {
    expect(homeStatusTone({ dueInDays: [0, 5, undefined], attentionTotal: 3, unreadAlertCount: 0 })).toBe("upcoming");
    expect(homeStatusTone({ dueInDays: [], attentionTotal: 0, unreadAlertCount: 2 })).toBe("upcoming");
  });

  it("is green when nothing is waiting", () => {
    expect(homeStatusTone({ dueInDays: [], attentionTotal: 0, unreadAlertCount: 0 })).toBe("clear");
  });
});
