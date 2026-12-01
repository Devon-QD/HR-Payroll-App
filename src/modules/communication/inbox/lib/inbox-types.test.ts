import { describe, expect, it } from "vitest";

import {
  applyInboxState,
  countInbox,
  dedupeInboxItems,
  type InboxItem,
  parseInboxTab,
  parseInboxType,
  sortInboxItems,
} from "./inbox-types";

const item = (over: Partial<InboxItem>): InboxItem => ({
  key: "leave:r1:1",
  type: "leave",
  tab: "todo",
  title: "t",
  subtitle: "s",
  at: "2027-01-04T09:00:00.000Z",
  href: "/x",
  urgency: "medium",
  badge: null,
  unread: true,
  canMarkDone: false,
  ref: {},
  ...over,
});

describe("inbox state", () => {
  it("opened items stop counting as unread; only To do counts", () => {
    const items = [
      item({ key: "leave:a:1" }),
      item({ key: "leave:b:1" }),
      item({ key: "leave-own:c", tab: "waiting" }),
    ];
    const applied = applyInboxState(items, new Map([["leave:a:1", { readAt: new Date(), doneAt: null }]]));
    expect(applied.map((i) => i.unread)).toEqual([false, true, false]);
    expect(countInbox(applied)).toEqual({ todo: 2, waiting: 1, done: 0, unread: 1 });
  });

  it("only reminders can be ticked off into Done; approvals ignore a done flag", () => {
    const doneAt = new Date("2027-01-05T10:00:00.000Z");
    const items = [
      item({ key: "contract:c1:2027-01-31", type: "contract", canMarkDone: true }),
      item({ key: "leave:r1:1", canMarkDone: false }),
    ];
    const applied = applyInboxState(
      items,
      new Map([
        ["contract:c1:2027-01-31", { readAt: doneAt, doneAt }],
        ["leave:r1:1", { readAt: null, doneAt }],
      ]),
    );
    expect(applied[0]).toMatchObject({ tab: "done", unread: false, at: doneAt.toISOString() });
    expect(applied[1]).toMatchObject({ tab: "todo", unread: true });
  });

  it("sorts To do by urgency then age, other tabs newest first", () => {
    const a = item({ key: "a", urgency: "medium", at: "2027-01-01T00:00:00.000Z" });
    const b = item({ key: "b", urgency: "high", at: "2027-01-03T00:00:00.000Z" });
    const c = item({ key: "c", urgency: "medium", at: "2027-01-02T00:00:00.000Z" });
    expect(sortInboxItems([a, b, c], "todo").map((i) => i.key)).toEqual(["b", "a", "c"]);
    expect(sortInboxItems([a, b, c], "done").map((i) => i.key)).toEqual(["b", "c", "a"]);
  });

  it("parses tab and type params defensively", () => {
    expect(parseInboxTab("waiting")).toBe("waiting");
    expect(parseInboxTab("nope")).toBe("todo");
    expect(parseInboxType("announcement")).toBe("announcement");
    expect(parseInboxType("__proto__")).toBeNull();
    expect(parseInboxType(undefined)).toBeNull();
  });
});

describe("inbox de-duplication", () => {
  it("keeps one row per key, preferring 'assigned to you' over the HR pool, and counts unread once", () => {
    const pool = item({ key: "leave:r1:2", ref: { leaveRequestId: "r1", reason: "pool" }, badge: { label: "HR pool", tone: "secondary" } });
    const assigned = item({ key: "leave:r1:2", ref: { leaveRequestId: "r1", reason: "assigned" } });
    const other = item({ key: "leave:r2:1", ref: { leaveRequestId: "r2", reason: "pool" } });
    const deduped = dedupeInboxItems([pool, other, assigned]);
    expect(deduped.map((i) => i.key)).toEqual(["leave:r1:2", "leave:r2:1"]);
    expect(deduped[0]!.ref.reason).toBe("assigned");
    expect(deduped[0]!.badge).toBeNull();
    const counts = countInbox(applyInboxState(deduped, new Map()));
    expect(counts).toEqual({ todo: 2, waiting: 0, done: 0, unread: 2 });
  });

  it("prefers To do over Waiting / Done for the same key", () => {
    const done = item({ key: "announcement:a1", type: "announcement", tab: "done" });
    const todo = item({ key: "announcement:a1", type: "announcement", tab: "todo" });
    expect(dedupeInboxItems([done, todo])).toEqual([todo]);
  });
});
