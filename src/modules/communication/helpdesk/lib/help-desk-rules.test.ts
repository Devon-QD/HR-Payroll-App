import { describe, expect, it } from "vitest";

import {
  CATEGORY_BY_CODE,
  DESK_CATEGORIES,
  DESKS,
  handledDesks,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  addWorkingDays,
  chooseAssignee,
  confidentialHandlers,
  handlerInboxTab,
  inDeskTab,
  isAutoCloseDue,
  isUnread,
  nextStatus,
  nextTicketSequence,
  parseHelpDeskSettings,
  requesterInboxTab,
  targetProgress,
  targetsFor,
  ticketAccess,
  ticketNumber,
  workingMsBetween,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";

const H = 3_600_000;
// Mon 4 Jan 2027, 09:40 in Trinidad (UTC−4) = 13:40 UTC.
const MON_0940 = new Date("2027-01-04T13:40:00.000Z");

describe("catalogue", () => {
  it("has three desks and unique categories, each on a desk", () => {
    expect(DESKS.map((d) => d.code)).toEqual(["HR", "ACCOUNTS", "ASSETS"]);
    expect(new Set(DESK_CATEGORIES.map((c) => c.code)).size).toBe(DESK_CATEGORIES.length);
    for (const desk of DESKS) expect(DESK_CATEGORIES.some((c) => c.desk === desk.code)).toBe(true);
  });

  it("confidential categories are HR only, and every target is sane", () => {
    for (const c of DESK_CATEGORIES) {
      if (c.confidential) expect(c.desk).toBe("HR");
      expect(c.resolutionDays).toBeGreaterThanOrEqual(c.firstReplyDays);
    }
    expect(DESK_CATEGORIES.filter((c) => c.confidential).map((c) => c.code)).toEqual([
      "CONFIDENTIAL_GRIEVANCE",
      "CONFIDENTIAL_HEALTH",
    ]);
  });

  it("maps desk permissions to desks", () => {
    expect(handledDesks(["desk.hr.handle", "desk.assets.handle"])).toEqual(["HR", "ASSETS"]);
    expect(handledDesks(["desk.confidential", "desk.settings"])).toEqual([]);
  });
});

describe("settings", () => {
  it("defaults when the row is missing or malformed", () => {
    expect(parseHelpDeskSettings(null)).toEqual({ autoCloseDays: 3, targets: {}, confidentialHandlerUserIds: [] });
    expect(parseHelpDeskSettings({ autoCloseDays: 99, targets: "x", confidentialHandlerUserIds: [1, ""] })).toEqual({
      autoCloseDays: 3,
      targets: {},
      confidentialHandlerUserIds: [],
    });
  });

  it("keeps valid per-category overrides only (resolution ≥ first reply, unknown codes dropped)", () => {
    const s = parseHelpDeskSettings({
      autoCloseDays: 5,
      targets: {
        LETTERS: { firstReplyDays: 2, resolutionDays: 4 },
        PAYROLL_QUERY: { firstReplyDays: 5, resolutionDays: 2 },
        NOPE: { firstReplyDays: 1, resolutionDays: 1 },
      },
    });
    expect(s.autoCloseDays).toBe(5);
    expect(s.targets).toEqual({ LETTERS: { firstReplyDays: 2, resolutionDays: 4 } });
    expect(targetsFor(CATEGORY_BY_CODE.get("LETTERS")!, s)).toEqual({ firstReplyDays: 2, resolutionDays: 4 });
    expect(targetsFor(CATEGORY_BY_CODE.get("PAYROLL_QUERY")!, s)).toEqual({ firstReplyDays: 1, resolutionDays: 5 });
  });

  it("confidential handlers: named ones still holding the permission, else every holder", () => {
    const s = parseHelpDeskSettings({ confidentialHandlerUserIds: ["lead", "gone", "backup"] });
    expect(confidentialHandlers(s, ["backup", "lead", "other"])).toEqual(["lead", "backup"]);
    expect(confidentialHandlers(parseHelpDeskSettings({}), ["a", "b"])).toEqual(["a", "b"]);
    expect(confidentialHandlers(parseHelpDeskSettings({ confidentialHandlerUserIds: ["gone"] }), ["a"])).toEqual(["a"]);
  });
});

describe("working days", () => {
  it("skips weekends and holidays, keeping the clock time", () => {
    // Fri 8 Jan 09:40 + 1 working day → Mon 11 Jan 09:40.
    expect(addWorkingDays(new Date("2027-01-08T13:40:00Z"), 1).toISOString()).toBe("2027-01-11T13:40:00.000Z");
    // Mon + 2 with Tuesday a holiday → Thursday.
    expect(addWorkingDays(MON_0940, 2, new Set(["2027-01-05"])).toISOString()).toBe("2027-01-07T13:40:00.000Z");
  });

  it("uses the Trinidad day, not the UTC day", () => {
    // Fri 22:00 local = Sat 02:00 UTC; still Friday locally → next working day Mon.
    expect(addWorkingDays(new Date("2027-01-09T02:00:00Z"), 1).toISOString()).toBe("2027-01-12T02:00:00.000Z");
  });

  it("counts only working time between two instants", () => {
    const fri = new Date("2027-01-08T20:00:00Z"); // Fri 16:00 local
    const mon = new Date("2027-01-11T14:00:00Z"); // Mon 10:00 local
    // Fri 16:00→24:00 (8 h) + Mon 00:00→10:00 (10 h).
    expect(workingMsBetween(fri, mon)).toBe(18 * H);
    expect(workingMsBetween(mon, fri)).toBe(0);
  });

  it("progress: share of the target used, then overdue", () => {
    const due = addWorkingDays(MON_0940, 2);
    const halfway = targetProgress({ from: MON_0940, due, now: new Date(MON_0940.getTime() + 24 * H) });
    expect(halfway).toMatchObject({ percent: 50, overdue: false, tone: "success", label: "1 day left" });
    const late = targetProgress({ from: MON_0940, due, now: new Date(due.getTime() + 6 * H) });
    expect(late).toMatchObject({ percent: 100, overdue: true, tone: "destructive", label: "Overdue by 6 h" });
    const close = targetProgress({ from: MON_0940, due, now: new Date(due.getTime() - 6 * H) });
    expect(close).toMatchObject({ overdue: false, tone: "warning", label: "6 h left" });
  });
});

describe("numbers", () => {
  it("formats and increments per desk and year", () => {
    expect(ticketNumber("HR", 2027, 41)).toBe("HR-2027-0041");
    expect(nextTicketSequence(["HR-2027-0040", "HR-2027-0009", "ACCOUNTS-2027-0100", "HR-2026-0500"], "HR", 2027)).toBe(41);
    expect(nextTicketSequence([], "ASSETS", 2027)).toBe(1);
  });
});

describe("who sees a ticket", () => {
  const hr = { userId: "hr1", permissions: ["desk.hr.handle"] };
  const handler = { userId: "lead", permissions: ["desk.hr.handle", "desk.confidential"] };
  const backup = { userId: "backup", permissions: ["desk.hr.handle", "desk.confidential"] };
  const admin = { userId: "admin", permissions: ["desk.hr.handle", "desk.accounts.handle", "desk.assets.handle", "desk.settings"] };
  const base = { desk: "HR" as const, requesterUserId: "emp", assigneeUserId: null };
  const handlers = ["lead", "backup"];

  it("non-confidential: requester and the desk's handlers", () => {
    const t = { ...base, confidential: false };
    expect(ticketAccess({ ticket: t, viewer: { userId: "emp", permissions: [] }, confidentialHandlerIds: handlers })).toEqual({ view: true, requester: true, handle: false });
    expect(ticketAccess({ ticket: t, viewer: hr, confidentialHandlerIds: handlers }).handle).toBe(true);
    expect(ticketAccess({ ticket: t, viewer: { userId: "acc", permissions: ["desk.accounts.handle"] }, confidentialHandlerIds: handlers }).view).toBe(false);
    expect(ticketAccess({ ticket: t, viewer: { userId: "x", permissions: [] }, confidentialHandlerIds: handlers }).view).toBe(false);
  });

  it("confidential: only the requester and the assigned handler — not the desk, not admins, not the other handler", () => {
    const t = { ...base, confidential: true, assigneeUserId: "backup" };
    expect(ticketAccess({ ticket: t, viewer: backup, confidentialHandlerIds: handlers }).handle).toBe(true);
    expect(ticketAccess({ ticket: t, viewer: handler, confidentialHandlerIds: handlers }).view).toBe(false);
    expect(ticketAccess({ ticket: t, viewer: hr, confidentialHandlerIds: handlers }).view).toBe(false);
    expect(ticketAccess({ ticket: t, viewer: admin, confidentialHandlerIds: handlers }).view).toBe(false);
    expect(ticketAccess({ ticket: t, viewer: { userId: "emp", permissions: [] }, confidentialHandlerIds: handlers }).view).toBe(true);
    // Holding the permission without being a named handler is not enough.
    const stranger = { userId: "other", permissions: ["desk.confidential"] };
    expect(ticketAccess({ ticket: { ...t, assigneeUserId: null }, viewer: stranger, confidentialHandlerIds: handlers }).view).toBe(false);
  });

  it("nobody handles their own request", () => {
    const t = { ...base, confidential: false, requesterUserId: "hr1" };
    expect(ticketAccess({ ticket: t, viewer: hr, confidentialHandlerIds: [] })).toEqual({ view: true, requester: true, handle: false });
  });
});

describe("assignment", () => {
  const none = () => null;
  it("non-confidential tickets start in the desk pool", () => {
    expect(chooseAssignee({ confidential: false, requesterUserId: "e", requestedHandlerId: "lead", confidentialHandlerIds: ["lead"], delegateOf: none })).toBeNull();
  });

  it("confidential: the requester's choice is final, even if that person delegated", () => {
    const delegateOf = (id: string) => (id === "backup" ? "lead" : null);
    expect(chooseAssignee({ confidential: true, requesterUserId: "e", requestedHandlerId: "backup", confidentialHandlerIds: ["lead", "backup"], delegateOf })).toBe("backup");
  });

  it("confidential default: the lead, or their engine delegate if also a handler", () => {
    expect(chooseAssignee({ confidential: true, requesterUserId: "e", requestedHandlerId: null, confidentialHandlerIds: ["lead", "backup"], delegateOf: none })).toBe("lead");
    expect(chooseAssignee({ confidential: true, requesterUserId: "e", requestedHandlerId: null, confidentialHandlerIds: ["lead", "backup"], delegateOf: (id) => (id === "lead" ? "backup" : null) })).toBe("backup");
    // A delegate who is not a confidential handler is ignored.
    expect(chooseAssignee({ confidential: true, requesterUserId: "e", requestedHandlerId: null, confidentialHandlerIds: ["lead"], delegateOf: () => "outsider" })).toBe("lead");
  });

  it("never assigns the requester; none available → null", () => {
    expect(chooseAssignee({ confidential: true, requesterUserId: "lead", requestedHandlerId: "lead", confidentialHandlerIds: ["lead", "backup"], delegateOf: none })).toBe("backup");
    expect(chooseAssignee({ confidential: true, requesterUserId: "lead", requestedHandlerId: null, confidentialHandlerIds: ["lead"], delegateOf: none })).toBeNull();
  });
});

describe("status flow", () => {
  it("replies, waiting on staff, resolve, confirm and reopen", () => {
    expect(nextStatus("OPEN", "DESK_REPLY")).toBe("IN_PROGRESS");
    expect(nextStatus("OPEN", "DESK_REPLY_AND_WAIT")).toBe("WAITING_ON_STAFF");
    expect(nextStatus("WAITING_ON_STAFF", "REQUESTER_REPLY")).toBe("IN_PROGRESS");
    expect(nextStatus("OPEN", "REQUESTER_REPLY")).toBe("OPEN");
    expect(nextStatus("IN_PROGRESS", "NOTE")).toBe("IN_PROGRESS");
    expect(nextStatus("IN_PROGRESS", "RESOLVE")).toBe("RESOLVED");
    expect(nextStatus("RESOLVED", "CONFIRM")).toBe("CLOSED");
    expect(nextStatus("RESOLVED", "REOPEN")).toBe("IN_PROGRESS");
    expect(nextStatus("RESOLVED", "AUTO_CLOSE")).toBe("CLOSED");
  });

  it("refuses moves that make no sense", () => {
    expect(nextStatus("RESOLVED", "REQUESTER_REPLY")).toHaveProperty("error");
    expect(nextStatus("CLOSED", "DESK_REPLY")).toHaveProperty("error");
    expect(nextStatus("IN_PROGRESS", "CONFIRM")).toHaveProperty("error");
    expect(nextStatus("CLOSED", "REOPEN")).toHaveProperty("error");
    expect(nextStatus("OPEN", "AUTO_CLOSE")).toHaveProperty("error");
  });

  it("auto-closes resolved tickets after N days only", () => {
    const resolvedAt = new Date("2027-01-04T12:00:00Z");
    expect(isAutoCloseDue({ status: "RESOLVED", resolvedAt, now: new Date("2027-01-07T11:59:00Z"), autoCloseDays: 3 })).toBe(false);
    expect(isAutoCloseDue({ status: "RESOLVED", resolvedAt, now: new Date("2027-01-07T12:00:00Z"), autoCloseDays: 3 })).toBe(true);
    expect(isAutoCloseDue({ status: "IN_PROGRESS", resolvedAt, now: new Date("2027-02-01T00:00:00Z"), autoCloseDays: 3 })).toBe(false);
  });
});

describe("tabs and inbox placement", () => {
  it("desk tabs", () => {
    const t = (status: "OPEN" | "IN_PROGRESS" | "WAITING_ON_STAFF" | "RESOLVED" | "CLOSED", assigneeUserId: string | null = null) => ({ status, assigneeUserId });
    expect(inDeskTab(t("OPEN"), "open", "me")).toBe(true);
    expect(inDeskTab(t("WAITING_ON_STAFF"), "open", "me")).toBe(false);
    expect(inDeskTab(t("WAITING_ON_STAFF", "me"), "mine", "me")).toBe(true);
    expect(inDeskTab(t("RESOLVED", "me"), "mine", "me")).toBe(false);
    expect(inDeskTab(t("WAITING_ON_STAFF"), "waiting", "me")).toBe(true);
    expect(inDeskTab(t("CLOSED"), "resolved", "me")).toBe(true);
  });

  it("requester: To do when the desk waits on them, Waiting on others while with the desk", () => {
    expect(requesterInboxTab("OPEN")).toBe("waiting");
    expect(requesterInboxTab("IN_PROGRESS")).toBe("waiting");
    expect(requesterInboxTab("WAITING_ON_STAFF")).toBe("todo");
    expect(requesterInboxTab("RESOLVED")).toBe("todo");
    expect(requesterInboxTab("CLOSED")).toBe("done");
  });

  it("handler: pool and own open work is To do; someone else's ticket is not in the inbox", () => {
    expect(handlerInboxTab({ status: "OPEN", assigneeUserId: null }, "me")).toBe("todo");
    expect(handlerInboxTab({ status: "IN_PROGRESS", assigneeUserId: "me" }, "me")).toBe("todo");
    expect(handlerInboxTab({ status: "WAITING_ON_STAFF", assigneeUserId: "me" }, "me")).toBe("waiting");
    expect(handlerInboxTab({ status: "CLOSED", assigneeUserId: "me" }, "me")).toBe("done");
    expect(handlerInboxTab({ status: "OPEN", assigneeUserId: "other" }, "me")).toBeNull();
    expect(handlerInboxTab({ status: "WAITING_ON_STAFF", assigneeUserId: null }, "me")).toBeNull();
  });

  it("unread when there is activity after the last read", () => {
    const at = new Date("2027-01-04T10:00:00Z");
    expect(isUnread(at, null)).toBe(true);
    expect(isUnread(at, new Date("2027-01-04T09:00:00Z"))).toBe(true);
    expect(isUnread(at, at)).toBe(false);
  });
});
