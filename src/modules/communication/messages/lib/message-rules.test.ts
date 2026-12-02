import { describe, expect, it } from "vitest";

import {
  canDeleteMessage,
  checkNewConversationParticipants,
  composerKeyAction,
  daySeparatorLabel,
  directKeyFor,
  groupByDay,
  lockLine,
  normaliseGroupTitle,
  normaliseMessageBody,
  otherInDirectKey,
  parseMessagesSettings,
  seenLabel,
  shouldShredAfterLeaving,
} from "@/src/modules/communication/messages/lib/message-rules";
import { isServedOverHttps } from "@/src/modules/communication/messages/lib/messages-transport";

describe("messages setting", () => {
  it("is off with no row, and retention defaults to keep", () => {
    expect(parseMessagesSettings(null)).toEqual({ enabled: false, retentionDays: null });
    expect(parseMessagesSettings({ enabled: "yes" })).toEqual({ enabled: false, retentionDays: null });
    expect(parseMessagesSettings({ enabled: true, retentionDays: 730 })).toEqual({ enabled: true, retentionDays: 730 });
    expect(parseMessagesSettings({ enabled: true, retentionDays: 3 })).toEqual({ enabled: true, retentionDays: null });
  });

  it("can be switched on only over HTTPS (localhost allowed outside production)", () => {
    expect(isServedOverHttps({ NODE_ENV: "production", APP_BASE_URL: "http://10.1.1.40:3002" })).toBe(false);
    expect(isServedOverHttps({ NODE_ENV: "production", APP_BASE_URL: "https://10.1.1.40:3443" })).toBe(true);
    expect(isServedOverHttps({ NODE_ENV: "production", APP_BASE_URL: "http://localhost:3000" })).toBe(false);
    expect(isServedOverHttps({ NODE_ENV: "development", APP_BASE_URL: "http://localhost:3100" })).toBe(true);
    expect(isServedOverHttps({ NODE_ENV: "development", APP_BASE_URL: "http://10.1.1.40:3002" })).toBe(false);
  });
});

describe("message text", () => {
  it("trims, rejects empty and over-long text, keeps inner new lines", () => {
    expect(normaliseMessageBody("  hello\r\nthere \n")).toEqual({ ok: true, body: "hello\nthere" });
    expect(normaliseMessageBody("   \n ")).toMatchObject({ ok: false });
    expect(normaliseMessageBody(42)).toMatchObject({ ok: false });
    expect(normaliseMessageBody("x".repeat(4001))).toMatchObject({ ok: false });
  });

  it("group names are single-line and short", () => {
    expect(normaliseGroupTitle("  Finance \n team ")).toBe("Finance team");
    expect(normaliseGroupTitle("   ")).toBeNull();
    expect(normaliseGroupTitle("x".repeat(200))).toHaveLength(80);
  });

  it("Enter sends, Shift+Enter is a new line, IME composition is left alone", () => {
    expect(composerKeyAction({ key: "Enter", shiftKey: false })).toBe("send");
    expect(composerKeyAction({ key: "Enter", shiftKey: true })).toBe("newline");
    expect(composerKeyAction({ key: "Enter", shiftKey: false, isComposing: true })).toBeNull();
    expect(composerKeyAction({ key: "a", shiftKey: false })).toBeNull();
  });
});

describe("participants", () => {
  const messageable = new Set(["b", "c"]);
  it("one person → DIRECT, more → GROUP; never yourself; only messageable people", () => {
    expect(checkNewConversationParticipants({ viewerId: "a", requested: ["b", "a", "b"], messageable })).toEqual({
      ok: true,
      others: ["b"],
      kind: "DIRECT",
    });
    expect(checkNewConversationParticipants({ viewerId: "a", requested: ["b", "c"], messageable })).toMatchObject({ kind: "GROUP" });
    expect(checkNewConversationParticipants({ viewerId: "a", requested: ["a"], messageable })).toMatchObject({ ok: false });
    expect(checkNewConversationParticipants({ viewerId: "a", requested: ["board"], messageable })).toMatchObject({ ok: false });
  });

  it("one DIRECT key per pair whoever starts it", () => {
    expect(directKeyFor("b", "a")).toBe(directKeyFor("a", "b"));
  });

  it("lock line counts the current participants", () => {
    expect(lockLine(2)).toBe("Only the 2 of you can read this conversation");
    expect(lockLine(5)).toBe("Only the 5 of you can read this conversation");
    expect(lockLine(1)).toBe("Only you can read this conversation");
  });
});

describe("delete, seen and day separators", () => {
  const sent = new Date("2026-12-01T14:00:00Z");
  it("only the sender deletes their own message, at any age; never twice, never a system line", () => {
    const m = { senderUserId: "a", deletedAt: null, kind: "MESSAGE" };
    expect(canDeleteMessage(m, "a")).toBe(true);
    expect(canDeleteMessage(m, "b")).toBe(false);
    expect(canDeleteMessage({ ...m, deletedAt: sent }, "a")).toBe(false);
    expect(canDeleteMessage({ ...m, kind: "SYSTEM" }, "a")).toBe(false);
  });

  it("the other person in a one-to-one comes from the pair key", () => {
    expect(otherInDirectKey("a:b", "a")).toBe("b");
    expect(otherInDirectKey("a:b", "b")).toBe("a");
    expect(otherInDirectKey("a:b", "c")).toBeNull();
    expect(otherInDirectKey(null, "a")).toBeNull();
  });

  it("a conversation is erased only when the last person deletes it", () => {
    expect(shouldShredAfterLeaving(1)).toBe(true);
    expect(shouldShredAfterLeaving(2)).toBe(false);
    expect(shouldShredAfterLeaving(5)).toBe(false);
  });

  it("seen when everyone else read past it", () => {
    const after = new Date(sent.getTime() + 1000);
    expect(seenLabel(sent, [null])).toBeNull();
    expect(seenLabel(sent, [after])).toBe("Seen");
    expect(seenLabel(sent, [after, null, after])).toBe("Seen by 2");
    expect(seenLabel(sent, [after, after])).toBe("Seen by everyone");
  });

  it("day separators on the business clock (UTC−4)", () => {
    const now = new Date("2026-12-01T15:00:00Z"); // 11:00 in Port of Spain
    expect(daySeparatorLabel(new Date("2026-12-01T05:00:00Z"), now)).toBe("Today");
    expect(daySeparatorLabel(new Date("2026-12-01T03:00:00Z"), now)).toBe("Yesterday"); // 23:00 on 30 Nov locally
    expect(daySeparatorLabel(new Date("2025-06-01T15:00:00Z"), now)).toBe("1 Jun 2025");
    const groups = groupByDay([
      { createdAt: "2026-11-30T15:00:00Z" },
      { createdAt: "2026-12-01T03:59:00Z" },
      { createdAt: "2026-12-01T04:01:00Z" },
    ]);
    expect(groups.map((g) => g.messages.length)).toEqual([2, 1]);
  });
});
