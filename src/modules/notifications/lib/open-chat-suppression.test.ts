import { describe, expect, it } from "vitest";

import {
  applyOpenChatSuppression,
  linkPath,
  openChatPath,
  suppressForOpenChat,
} from "@/src/modules/notifications/lib/open-chat-suppression";

const OPENED = Date.parse("2026-12-02T10:00:00.000Z");
const after = (s: number) => new Date(OPENED + s * 1000).toISOString();

const dm = (over: Partial<{ id: string; read: boolean; href: string; createdAt: string }> = {}) => ({
  id: "n1",
  read: false,
  href: "/messages/conv-1",
  createdAt: after(3),
  ...over,
});

const onChat = (pathname: string, over: Partial<{ visible: boolean; openSince: number | null }> = {}) => ({
  pathname,
  visible: true,
  openSince: OPENED,
  ...over,
});

describe("open chat paths", () => {
  it("knows conversations and requests, not the list or the new-request form", () => {
    expect(openChatPath("/messages/conv-1")).toBe("/messages/conv-1");
    expect(openChatPath("/messages/r/t-9")).toBe("/messages/r/t-9");
    expect(openChatPath("/messages")).toBeNull();
    expect(openChatPath("/messages/r/new")).toBeNull();
    expect(openChatPath("/notifications")).toBeNull();
    expect(openChatPath("/messages/conv-1/")).toBe("/messages/conv-1");
  });

  it("compares links by path only", () => {
    expect(linkPath("/messages/r/t-9?x=1#end")).toBe("/messages/r/t-9");
    expect(linkPath("https://hr.example/messages/r/t-9")).toBe("/messages/r/t-9");
    expect(linkPath(null)).toBeNull();
  });
});

describe("no pop-up while the chat is open", () => {
  it("a direct message for the open, visible conversation is quiet", () => {
    expect(suppressForOpenChat(dm(), onChat("/messages/conv-1"))).toBe(true);
  });

  it("a desk reply for the open, visible request is quiet (requester and handler links alike)", () => {
    expect(suppressForOpenChat(dm({ href: "/messages/r/t-9" }), onChat("/messages/r/t-9"))).toBe(true);
  });

  it("pops up for another conversation", () => {
    expect(suppressForOpenChat(dm({ href: "/messages/conv-2" }), onChat("/messages/conv-1"))).toBe(false);
  });

  it("pops up on another page, the Messages list included", () => {
    expect(suppressForOpenChat(dm(), onChat("/dashboard"))).toBe(false);
    expect(suppressForOpenChat(dm(), onChat("/messages"))).toBe(false);
  });

  it("pops up while the tab is hidden", () => {
    expect(suppressForOpenChat(dm(), onChat("/messages/conv-1", { visible: false }))).toBe(false);
    expect(suppressForOpenChat(dm(), onChat("/messages/conv-1", { openSince: null }))).toBe(false);
  });

  it("pops up for something that arrived before the chat was opened (or the tab came back)", () => {
    expect(suppressForOpenChat(dm({ createdAt: after(-60) }), onChat("/messages/conv-1"))).toBe(false);
    // …allowing a few seconds of clock difference.
    expect(suppressForOpenChat(dm({ createdAt: after(-2) }), onChat("/messages/conv-1"))).toBe(true);
  });

  it("ignores notifications already read and ones that link elsewhere", () => {
    expect(suppressForOpenChat(dm({ read: true }), onChat("/messages/conv-1"))).toBe(false);
    expect(suppressForOpenChat(dm({ href: "/people/leave/1" }), onChat("/messages/conv-1"))).toBe(false);
  });

  it("keeps the notification (marked read) and takes it off the bell count", () => {
    const leave = dm({ id: "n2", href: "/people/leave/1" });
    const result = applyOpenChatSuppression([dm(), leave], 2, onChat("/messages/conv-1"));
    expect(result.suppressedIds).toEqual(["n1"]);
    expect(result.unreadCount).toBe(1);
    expect(result.notifications).toEqual([{ ...dm(), read: true }, leave]);
  });

  it("changes nothing when no chat is open", () => {
    const list = [dm()];
    const result = applyOpenChatSuppression(list, 1, onChat("/dashboard"));
    expect(result).toEqual({ notifications: list, unreadCount: 1, suppressedIds: [] });
  });
});
