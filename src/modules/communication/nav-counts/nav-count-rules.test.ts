import { describe, expect, it } from "vitest";

import {
  badgeText,
  countsForHandler,
  countsForRequester,
  parseNavCounts,
} from "@/src/modules/communication/nav-counts/nav-count-rules";

const t0 = new Date("2026-12-02T10:00:00Z");
const later = new Date("2026-12-02T11:00:00Z");

describe("nav counts", () => {
  it("parses counts; anything else is 'no badge'", () => {
    expect(parseNavCounts({ inbox: 3, messages: 0, helpRequests: null, helpDesk: "2", announcements: -1 })).toEqual({
      inbox: 3,
      messages: 0,
      helpRequests: null,
      helpDesk: null,
      announcements: null,
      signOff: null,
      lowStock: null,
    });
    expect(parseNavCounts(null).inbox).toBeNull();
  });

  it("badges cap at 99+", () => {
    expect(badgeText(7)).toBe("7");
    expect(badgeText(100)).toBe("99+");
  });

  it("Help & requests: your open tickets with activity you have not read", () => {
    expect(countsForRequester({ status: "IN_PROGRESS", lastActivityAt: later }, t0)).toBe(true);
    expect(countsForRequester({ status: "IN_PROGRESS", lastActivityAt: t0 }, later)).toBe(false); // read
    expect(countsForRequester({ status: "RESOLVED", lastActivityAt: later }, null)).toBe(true);
    expect(countsForRequester({ status: "CLOSED", lastActivityAt: later }, null)).toBe(false);
  });

  it("Help desk: active, unassigned or yours, and unread — reading clears it", () => {
    const ticket = { status: "OPEN", assigneeUserId: null, lastActivityAt: later };
    expect(countsForHandler(ticket, "me", null)).toBe(true);
    expect(countsForHandler(ticket, "me", later)).toBe(false);
    expect(countsForHandler({ ...ticket, assigneeUserId: "me" }, "me", t0)).toBe(true);
    expect(countsForHandler({ ...ticket, assigneeUserId: "someone-else" }, "me", null)).toBe(false);
    expect(countsForHandler({ ...ticket, status: "RESOLVED" }, "me", null)).toBe(false);
  });
});

describe("bell To do count", () => {
  it("parses separately from the sidebar counts", async () => {
    const { parseTodoExtra } = await import("@/src/modules/communication/nav-counts/nav-count-rules");
    expect(parseTodoExtra({ todoExtra: 2 })).toBe(2);
    expect(parseTodoExtra({ todoExtra: -1 })).toBeNull();
    expect(parseTodoExtra(null)).toBeNull();
  });
});
