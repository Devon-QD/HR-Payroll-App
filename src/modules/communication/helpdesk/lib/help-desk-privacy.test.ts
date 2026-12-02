import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { applyInboxState, type InboxItem } from "@/src/modules/communication/inbox/lib/inbox-types";

const ROOT = path.resolve(__dirname, "..");
const service = readFileSync(path.join(ROOT, "services/help-desk-service.ts"), "utf8");
const queries = readFileSync(path.join(ROOT, "data/get-help-desk.ts"), "utf8");

/**
 * Confidentiality guards that are easy to break by accident: audit rows
 * carry metadata only, the requester never receives internal notes, and
 * confidential notifications carry no details.
 */
describe("help-desk privacy", () => {
  it("audit metadata never includes the subject or message text", () => {
    const meta = service.slice(service.indexOf("function auditMeta"), service.indexOf("async function audit("));
    expect(meta).not.toMatch(/subject|body/);
    // Every audit description is built from the number / desk / status only.
    for (const line of service.split("\n").filter((l) => /`Help desk/.test(l))) {
      expect(line, line).not.toMatch(/\$\{[^}]*(subject|body|comment)[^}]*\}/);
    }
    expect(service).not.toMatch(/newValues:\s*\{[^}]*(subject|body)/);
  });

  it("requesters only get REQUEST, REPLY and requester-visible events (filtered in the query)", () => {
    expect(queries).toMatch(
      /access\.handle \? \{\} : \{ OR: \[\{ kind: \{ in: \["REQUEST", "REPLY"\] \} \}, \{ kind: "EVENT", visibleToRequester: true \}\] \}/,
    );
  });

  it("confidential notifications and emails carry no subject", () => {
    const fn = service.slice(service.indexOf("async function notifyConfidential"), service.indexOf("// ── Load with access"));
    expect(fn).not.toMatch(/subject\b(?!:)|\.subject/);
    expect(fn).toContain("details are never sent by email");
  });

  it("shared desk queues exclude confidential tickets unless assigned to the viewer", () => {
    expect(queries).toContain("const shared: Prisma.HelpDeskTicketWhereInput = { confidential: false };");
    expect(queries).toMatch(/confidential: true, OR: \[\{ assigneeUserId: viewer\.userId \}, \{ assigneeUserId: null \}\]/);
  });
});

describe("inbox read state for help-desk items", () => {
  const item = (over: Partial<InboxItem>): InboxItem => ({
    key: "desk:t1",
    type: "desk",
    tab: "todo",
    title: "t",
    subtitle: "s",
    at: "2027-01-04T10:00:00.000Z",
    href: "/messages/r/t1",
    urgency: "medium",
    badge: null,
    unread: true,
    canMarkDone: false,
    ref: {},
    ...over,
  });

  it("keeps the ticket's own unread flag (a new reply makes it unread again)", () => {
    const states = new Map([["desk:t1", { readAt: new Date(), doneAt: null }]]);
    expect(applyInboxState([item({ unread: true })], states)[0]!.unread).toBe(true);
    expect(applyInboxState([item({ unread: false })], new Map())[0]!.unread).toBe(false);
    expect(applyInboxState([item({ unread: true, tab: "waiting" })], new Map())[0]!.unread).toBe(false);
  });
});
