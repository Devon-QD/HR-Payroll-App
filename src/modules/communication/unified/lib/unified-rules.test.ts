import { describe, expect, it } from "vitest";

import {
  canArchive,
  combinedMessagesCount,
  countedUnread,
  type DirectRow,
  filterCounts,
  inAllView,
  legacyHelpDeskTarget,
  matchesSearch,
  mergeRows,
  parseFilter,
  queueDesks,
  type RequestRow,
  rowInView,
  ticketMarker,
  visibleRows,
} from "@/src/modules/communication/unified/lib/unified-rules";

const ME = "me";

function dm(over: Partial<DirectRow> = {}): DirectRow {
  return {
    type: "direct",
    id: "c1",
    href: "/messages/c1",
    kind: "DIRECT",
    title: "Riley Chen",
    initials: "RC",
    participantCount: 2,
    at: "2027-01-04T10:24:00.000Z",
    preview: "Perfect, I'll bring the signed copy",
    previewFromSelf: false,
    previewSender: null,
    unread: 0,
    muted: false,
    archived: false,
    ...over,
  };
}

function req(over: Partial<RequestRow> = {}): RequestRow {
  return {
    type: "request",
    role: "requester",
    id: "t1",
    href: "/messages/r/t1",
    number: "ACC-2027-0012",
    desk: "ACCOUNTS",
    categoryLabel: "Payslip query",
    confidential: false,
    subject: "Payslip query, November",
    status: "IN_PROGRESS",
    priority: "NORMAL",
    requesterName: "Me Myself",
    assigneeName: null,
    assigneeUserId: null,
    at: "2027-01-03T09:00:00.000Z",
    unread: 0,
    progress: null,
    withdrawn: false,
    archived: false,
    deletedForMe: false,
    ...over,
  };
}

const view = (filter: "all" | "direct" | "mine" | "queue" | "archived", extra: Partial<{ desk: "HR" | "ACCOUNTS" | "ASSETS" | null; tab: "open" | "mine" | "waiting" | "resolved" }> = {}) => ({
  filter,
  desk: extra.desk ?? null,
  tab: extra.tab ?? "open",
  viewerId: ME,
});

describe("unified list: merging", () => {
  it("mixes conversations and requests, newest activity first", () => {
    const rows = mergeRows(
      [dm({ id: "c1", at: "2027-01-04T10:24:00.000Z" }), dm({ id: "c2", at: "2027-01-02T08:00:00.000Z" })],
      [req({ id: "t1", at: "2027-01-03T09:00:00.000Z" }), req({ id: "t2", role: "handler", at: "2027-01-04T09:40:00.000Z" })],
    );
    expect(rows.map((r) => r.id)).toEqual(["c1", "t2", "t1", "c2"]);
  });

  it("is stable for equal times and never lists a request twice (the requester row wins)", () => {
    const at = "2027-01-04T10:00:00.000Z";
    const rows = mergeRows([dm({ id: "b", at })], [req({ id: "a", at, role: "handler" }), req({ id: "a", at, role: "requester" })]);
    expect(rows.map((r) => `${r.type}:${r.id}`)).toEqual(["request:a", "direct:b"]);
    expect((rows[0] as RequestRow).role).toBe("requester");
  });
});

describe("unified list: filters", () => {
  const rows = [
    dm({ id: "c1" }),
    req({ id: "mine", role: "requester", status: "CLOSED" }),
    req({ id: "pool", role: "handler", desk: "HR", status: "OPEN" }),
    req({ id: "taken", role: "handler", desk: "HR", status: "IN_PROGRESS", assigneeUserId: "someone-else" }),
    req({ id: "my-work", role: "handler", desk: "HR", status: "WAITING_ON_STAFF", assigneeUserId: ME }),
    req({ id: "my-resolved", role: "handler", desk: "HR", status: "RESOLVED", assigneeUserId: ME }),
    req({ id: "acc", role: "handler", desk: "ACCOUNTS", status: "OPEN" }),
    req({ id: "done", role: "handler", desk: "HR", status: "CLOSED", assigneeUserId: ME }),
  ];
  const ids = (f: Parameters<typeof view>[0], extra?: Parameters<typeof view>[1]) =>
    rows.filter((r) => rowInView(r, view(f, extra))).map((r) => r.id);

  it("All: conversations, all my requests, and queue work that is mine to look at", () => {
    expect(ids("all")).toEqual(["c1", "mine", "pool", "my-work", "my-resolved", "acc"]);
  });

  it("Direct and My requests", () => {
    expect(ids("direct")).toEqual(["c1"]);
    expect(ids("mine")).toEqual(["mine"]);
  });

  it("Desk queue: one desk at a time, with the old desk tabs", () => {
    expect(ids("queue", { desk: "HR", tab: "open" })).toEqual(["pool", "taken"]);
    expect(ids("queue", { desk: "HR", tab: "mine" })).toEqual(["my-work"]);
    expect(ids("queue", { desk: "HR", tab: "waiting" })).toEqual(["my-work"]);
    expect(ids("queue", { desk: "HR", tab: "resolved" })).toEqual(["my-resolved", "done"]);
    expect(ids("queue", { desk: "ACCOUNTS", tab: "open" })).toEqual(["acc"]);
  });

  it("a requester row never shows in the desk queue, a queue row never in My requests", () => {
    expect(inAllView(req({ role: "requester", status: "CLOSED" }), ME)).toBe(true);
    expect(rowInView(req({ role: "requester", status: "OPEN" }), view("queue", { desk: "ACCOUNTS" }))).toBe(false);
    expect(rowInView(req({ role: "handler" }), view("mine"))).toBe(false);
  });

  it("parses unknown filters as All", () => {
    expect(parseFilter("queue")).toBe("queue");
    expect(parseFilter("nonsense")).toBe("all");
    expect(parseFilter(null)).toBe("all");
  });
});

describe("unified list: search", () => {
  it("covers people, request subjects, numbers and requester names", () => {
    expect(matchesSearch(dm({ title: "Riley Chen" }), "riley")).toBe(true);
    expect(matchesSearch(req({ subject: "Employment letter for bank" }), "LETTER")).toBe(true);
    expect(matchesSearch(req({ number: "HR-2027-0041" }), "0041")).toBe(true);
    expect(matchesSearch(req({ requesterName: "Taylor Brooks" }), "taylor")).toBe(true);
    expect(matchesSearch(dm({ title: "Riley Chen" }), "payslip")).toBe(false);
    expect(visibleRows([dm(), req()], view("all"), "  ")).toHaveLength(2);
  });

  it("never searches message text (DM previews are not matched)", () => {
    expect(matchesSearch(dm({ preview: "secret salary figure" }), "salary")).toBe(false);
  });
});

describe("unified counts", () => {
  it("adds unread DMs, my requests with news, and my queue work; per filter", () => {
    const rows = [
      dm({ id: "c1", unread: 2 }),
      dm({ id: "c2", unread: 1 }),
      req({ id: "mine", role: "requester", unread: 3, status: "WAITING_ON_STAFF" }),
      req({ id: "mine-closed", role: "requester", unread: 1, status: "CLOSED" }),
      req({ id: "pool", role: "handler", unread: 4, status: "OPEN" }),
      req({ id: "taken", role: "handler", unread: 1, status: "OPEN", assigneeUserId: "someone-else" }),
      req({ id: "resolved", role: "handler", unread: 1, status: "RESOLVED", assigneeUserId: ME }),
    ];
    // A request counts once however many messages are new (like the old badges).
    expect(filterCounts(rows, ME)).toEqual({ all: 5, direct: 3, mine: 1, queue: 1, archived: 0 });
    expect(countedUnread(rows[5]!, ME)).toBe(0);
  });

  it("the sidebar count is null only when the person has none of the three", () => {
    expect(combinedMessagesCount({ direct: null, myRequests: null, deskQueue: null })).toBeNull();
    expect(combinedMessagesCount({ direct: null, myRequests: 0, deskQueue: null })).toBe(0);
    expect(combinedMessagesCount({ direct: 2, myRequests: 1, deskQueue: 3 })).toBe(6);
    expect(combinedMessagesCount({ direct: 2, myRequests: null, deskQueue: null })).toBe(2);
  });

  it("queue desks: the desks handled, plus HR for a confidential handler", () => {
    expect(queueDesks({ desks: [], isConfidentialHandler: false })).toEqual([]);
    expect(queueDesks({ desks: [], isConfidentialHandler: true })).toEqual(["HR"]);
    expect(queueDesks({ desks: ["ASSETS", "ACCOUNTS"], isConfidentialHandler: false })).toEqual(["ACCOUNTS", "ASSETS"]);
  });
});

describe("live markers", () => {
  const base = {
    id: "t1",
    updatedAt: new Date("2027-01-04T10:00:00.000Z"),
    lastActivityAt: new Date("2027-01-04T09:00:00.000Z"),
    status: "IN_PROGRESS",
    assigneeUserId: "h1",
    priority: "NORMAL",
    closeReason: null,
  };

  it("an internal note (updatedAt only) changes the desk's marker but not the requester's", () => {
    const afterNote = { ...base, updatedAt: new Date("2027-01-04T10:05:00.000Z") };
    expect(ticketMarker(afterNote, "requester", null)).toBe(ticketMarker(base, "requester", null));
    expect(ticketMarker(afterNote, "handler", null)).not.toBe(ticketMarker(base, "handler", null));
  });

  it("replies, status, assignee and priority reach the requester", () => {
    const r = (over: Partial<typeof base>) => ticketMarker({ ...base, ...over }, "requester", null);
    const before = r({});
    expect(r({ lastActivityAt: new Date("2027-01-04T11:00:00.000Z") })).not.toBe(before);
    expect(r({ status: "RESOLVED" })).not.toBe(before);
    expect(r({ assigneeUserId: "h2" })).not.toBe(before);
    expect(r({ priority: "HIGH" })).not.toBe(before);
  });
});

describe("old Help & requests / Help desk links", () => {
  const go = (url: string) => {
    const u = new URL(url, "https://hr.example");
    return legacyHelpDeskTarget(u.pathname, u.searchParams);
  };

  it("land on the same request or view in Messages", () => {
    expect(go("/help")).toBe("/messages?filter=mine");
    expect(go("/help/new")).toBe("/messages/r/new");
    expect(go("/help/new?desk=ASSETS")).toBe("/messages/r/new?desk=ASSETS");
    expect(go("/help/ck123")).toBe("/messages/r/ck123");
    expect(go("/desk?desk=HR&ticket=ck9")).toBe("/messages/r/ck9");
    expect(go("/desk")).toBe("/messages?filter=queue");
    expect(go("/desk?desk=ACCOUNTS&tab=resolved")).toBe("/messages?filter=queue&desk=ACCOUNTS&tab=resolved");
    expect(go("/desk/settings")).toBe("/settings/help-desk");
  });

  it("leaves everything else alone", () => {
    expect(go("/helpers")).toBeNull();
    expect(go("/desktop")).toBeNull();
    expect(go("/messages")).toBeNull();
    expect(go("/help/a/b")).toBeNull();
  });
});

describe("archived rows", () => {
  it("show only under Archived, never in other views or counts", () => {
    const rows = [dm({ id: "c9", unread: 2, archived: true }), req({ id: "t9", archived: true }), dm({ id: "c1" })];
    expect(visibleRows(rows, view("all"), "").map((r) => r.id)).toEqual(["c1"]);
    expect(visibleRows(rows, view("direct"), "").map((r) => r.id)).toEqual(["c1"]);
    expect(visibleRows(rows, view("mine"), "")).toEqual([]);
    expect(visibleRows(rows, view("archived"), "").map((r) => r.id).sort()).toEqual(["c9", "t9"]);
    expect(filterCounts(rows, ME).all).toBe(0);
  });

  it("can be applied to conversations and my own requests, never to desk-queue rows", () => {
    expect(canArchive(dm())).toBe(true);
    expect(canArchive(req())).toBe(true);
    expect(canArchive(req({ role: "handler" }))).toBe(false);
  });

  it("the filter parses", () => {
    expect(parseFilter("archived")).toBe("archived");
  });
});

describe("requests deleted from my side", () => {
  it("are hidden from every view and count", () => {
    const rows = [req({ id: "t9", deletedForMe: true, unread: 2 }), dm({ id: "c1" })];
    for (const f of ["all", "mine", "archived", "direct"] as const) {
      expect(visibleRows(rows, view(f), "").map((r) => r.id), f).not.toContain("t9");
    }
    expect(filterCounts(rows, ME).all).toBe(0);
  });

  it("a handler still finds an active one in the Desk queue, never a closed one", () => {
    const open = req({ id: "t8", role: "handler", status: "OPEN", deletedForMe: true });
    const closed = req({ id: "t7", role: "handler", status: "CLOSED", deletedForMe: true });
    expect(visibleRows([open, closed], view("queue", { tab: "open" }), "").map((r) => r.id)).toEqual(["t8"]);
    expect(visibleRows([open, closed], view("queue", { tab: "resolved" }), "")).toEqual([]);
    expect(visibleRows([open], view("all"), "")).toEqual([]);
  });
});
