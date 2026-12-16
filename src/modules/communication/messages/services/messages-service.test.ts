import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Privacy guarantees of direct messages, exercised through the real service
 * and route handlers against an in-memory database:
 *   * a non-participant — including a super administrator holding every
 *     permission — gets "not found" for the conversation and every API on it;
 *   * bodies (and group names) are stored as ciphertext;
 *   * bodies never reach audit rows, notifications or the email outbox.
 */

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  users: [] as Row[],
  settings: [] as Row[],
  conversations: [] as Row[],
  keys: [] as Row[],
  participants: [] as Row[],
  messages: [] as Row[],
  audit: [] as Row[],
  notifications: [] as Row[],
  notificationRecipients: [] as Row[],
  emails: [] as Row[],
  session: { userId: "" },
  capabilities: new Map<string, string[]>(),
  /** Each interactive transaction's statements, in order ("model.method"). */
  transactions: [] as string[][],
  /** Runs once, just before the next conversation lock is granted. */
  beforeLock: null as (() => Promise<void> | void) | null,
}));

vi.hoisted(() => {
  process.env.MESSAGES_ENCRYPTION_KEY = "test-messages-key-".padEnd(48, "k");
  process.env.APP_BASE_URL = "https://staging.example";
});

/** Minimal Prisma `where` matcher for the fields the service uses. */
function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === "AND") {
      if (!(cond as Row[]).every((c) => matches(row, c))) return false;
      continue;
    }
    if (key === "OR") {
      if (!(cond as Row[]).some((c) => matches(row, c))) return false;
      continue;
    }
    if (key === "conversation") {
      const conv = db.conversations.find((c) => c.id === row.conversationId);
      if (!conv || !matches(conv, cond as Row)) return false;
      continue;
    }
    if (key === "notification") {
      const n = db.notifications.find((x) => x.id === row.notificationId);
      if (!n || !matches(n, cond as Row)) return false;
      continue;
    }
    if (key === "roles") {
      // users: { roles: { some: … messages.use … } }
      if (!(row._permissions as string[]).includes("messages.use")) return false;
      continue;
    }
    if (key === "employee") {
      const e = row.employee as Row | null;
      if (!e || !matches(e, cond as Row)) return false;
      continue;
    }
    const value = row[key];
    if (cond === null) {
      if (value != null) return false;
      continue;
    }
    if (cond instanceof Date || typeof cond !== "object") {
      if (cond instanceof Date ? (value as Date)?.getTime() !== cond.getTime() : value !== cond) return false;
      continue;
    }
    const c = cond as Row;
    if ("not" in c && (c.not === null ? value == null : value === c.not)) return false;
    if ("in" in c && !(c.in as unknown[]).includes(value)) return false;
    if ("gt" in c && !((value as Date).getTime() > (c.gt as Date).getTime())) return false;
    if ("gte" in c && !((value as Date).getTime() >= (c.gte as Date).getTime())) return false;
    if ("lt" in c && !((value as Date).getTime() < (c.lt as Date).getTime())) return false;
    if ("lte" in c && !((value as Date).getTime() <= (c.lte as Date).getTime())) return false;
    if ("contains" in c && !String(value ?? "").toLowerCase().includes(String(c.contains).toLowerCase())) return false;
  }
  return true;
}

function remove(rows: Row[], where: Row): { count: number } {
  const keep = rows.filter((r) => !matches(r, where));
  const count = rows.length - keep.length;
  rows.splice(0, rows.length, ...keep);
  return { count };
}

function withConversation(p: Row, include: Row | undefined): Row {
  if (!include?.conversation) return { ...p };
  const conv = db.conversations.find((c) => c.id === p.conversationId)!;
  const inc = (include.conversation as { include?: Row }).include ?? {};
  const out: Row = { ...conv };
  if (inc.keys) out.keys = db.keys.filter((k) => k.conversationId === conv.id);
  if (inc.participants) {
    const where = (inc.participants as { where?: Row }).where;
    out.participants = db.participants.filter((x) => x.conversationId === conv.id && matches(x, where));
  }
  if (inc.messages) {
    out.messages = db.messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
      .slice(0, 1);
  }
  return { ...p, conversation: out };
}

vi.mock("@/lib/prisma", () => {
  const prisma: Row = {
    userArchive: { findMany: vi.fn(async () => []) },
    userDeletedItem: { findMany: vi.fn(async () => []) },
    user: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        db.users.filter((u) => {
          const w = { ...where } as Row;
          const id = w.id as Row | undefined;
          delete w.id;
          if (id && "in" in id && !(id.in as string[]).includes(u.id as string)) return false;
          if (id && "not" in id && u.id === id.not) return false;
          return matches(u, w);
        }),
      ),
    },
    domainSetting: {
      findUnique: vi.fn(async ({ where }: { where: { organizationId_settingCode: Row } }) =>
        db.settings.find(
          (s) =>
            s.organizationId === where.organizationId_settingCode.organizationId &&
            s.settingCode === where.organizationId_settingCode.settingCode,
        ) ?? null,
      ),
      findMany: vi.fn(async () => db.settings),
    },
    messageParticipant: {
      findUnique: vi.fn(async ({ where, include }: { where: { conversationId_userId: Row }; include?: Row }) => {
        const p = db.participants.find(
          (x) => x.conversationId === where.conversationId_userId.conversationId && x.userId === where.conversationId_userId.userId,
        );
        return p ? withConversation(p, include) : null;
      }),
      findMany: vi.fn(async ({ where, include, select }: { where: Row; include?: Row; select?: Row }) =>
        db.participants
          .filter((p) => matches(p, where))
          .map((p) =>
            select?.conversation
              ? { ...p, conversation: { ...db.conversations.find((c) => c.id === p.conversationId)! } }
              : withConversation(p, include),
          ),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
        const p = db.participants.find((x) => x.id === where.id)!;
        Object.assign(p, data);
        return p;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const rows = db.participants.filter((p) => matches(p, where));
        for (const p of rows) Object.assign(p, data);
        return { count: rows.length };
      }),
      deleteMany: vi.fn(async ({ where }: { where: Row }) => remove(db.participants, where)),
      createMany: vi.fn(async ({ data }: { data: Row[] }) => {
        for (const d of data) db.participants.push({ id: `p${db.participants.length + 1}`, leftAt: null, mutedAt: null, ...d });
        return { count: data.length };
      }),
    },
    messageConversation: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (data.directKey && db.conversations.some((c) => c.directKey === data.directKey)) throw new Error("unique");
        db.conversations.push({ updatedAt: new Date(), ...data });
        return data;
      }),
      findUnique: vi.fn(async ({ where }: { where: Row }) => db.conversations.find((c) => matches(c, where)) ?? null),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const c = db.conversations.find((x) => x.id === where.id)!;
        remove(db.conversations, { id: where.id });
        return c;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
        const c = db.conversations.find((x) => x.id === where.id)!;
        // @updatedAt: always moves forward (1 ms at least, like a real write).
        const prev = (c.updatedAt as Date | undefined)?.getTime() ?? 0;
        Object.assign(c, data, { updatedAt: new Date(Math.max(Date.now(), prev + 1)) });
        return c;
      }),
    },
    messageConversationKey: {
      deleteMany: vi.fn(async ({ where }: { where: Row }) => remove(db.keys, where)),
      create: vi.fn(async ({ data }: { data: Row }) => {
        db.keys.push({ ...data });
        return data;
      }),
    },
    directMessage: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        db.messages.push({ deletedAt: null, purgedAt: null, ...data });
        return data;
      }),
      findMany: vi.fn(async ({ where, take }: { where: Row; take?: number }) =>
        db.messages
          .filter((m) => matches(m, where))
          .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
          .slice(0, take ?? 1000),
      ),
      findFirst: vi.fn(async ({ where }: { where: Row }) => db.messages.find((m) => matches(m, where)) ?? null),
      count: vi.fn(async ({ where }: { where: Row }) => db.messages.filter((m) => matches(m, where)).length),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
        const m = db.messages.find((x) => x.id === where.id)!;
        Object.assign(m, data);
        return m;
      }),
      deleteMany: vi.fn(async ({ where }: { where: Row }) => remove(db.messages, where)),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const rows = db.messages.filter((m) => matches(m, where));
        for (const m of rows) Object.assign(m, data);
        return { count: rows.length };
      }),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        db.audit.push(data);
        return data;
      }),
    },
    notification: {
      create: vi.fn(async ({ data }: { data: Row & { recipients: { create: Row[] } } }) => {
        const id = `n${db.notifications.length + 1}`;
        const { recipients, ...rest } = data;
        db.notifications.push({ id, ...rest });
        for (const r of recipients.create) db.notificationRecipients.push({ notificationId: id, ...r });
        return { id, ...rest };
      }),
    },
    notificationRecipient: {
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const rows = db.notificationRecipients.filter((r) => matches(r, where));
        for (const r of rows) Object.assign(r, data);
        return { count: rows.length };
      }),
    },
  };
  // lockConversation: SELECT … FOR UPDATE on the conversation row.
  prisma.$queryRaw = vi.fn(async (_sql: TemplateStringsArray, id: string) => {
    const hook = db.beforeLock;
    db.beforeLock = null;
    await hook?.();
    return db.conversations.filter((c) => c.id === id).map((c) => ({ lastMessageAt: c.lastMessageAt }));
  });
  prisma.$transaction = vi.fn(async (arg: (tx: Row) => Promise<unknown>) => {
    const log: string[] = [];
    db.transactions.push(log);
    const tx = Object.fromEntries(
      Object.entries(prisma)
        .filter(([key]) => key !== "$transaction")
        .map(([key, value]) => {
          if (typeof value === "function") {
            return [
              key,
              (sql: TemplateStringsArray, ...values: unknown[]) => {
                log.push(/message_conversations"[^]*FOR UPDATE/.test(sql.join("?")) ? "lock conversation" : key);
                return (value as (...args: unknown[]) => unknown)(sql, ...values);
              },
            ];
          }
          const model = Object.entries(value as Record<string, (...args: unknown[]) => unknown>).map(([method, run]) => [
            method,
            (...args: unknown[]) => {
              log.push(`${key}.${method}`);
              return run(...args);
            },
          ]);
          return [key, Object.fromEntries(model)];
        }),
    );
    return arg(tx);
  });
  return { prisma };
});

vi.mock("@/src/modules/notifications/services/email-queue", () => ({
  queueEmail: vi.fn(async (input: Row) => {
    db.emails.push(input);
  }),
}));
vi.mock("@/src/modules/admin/data/get-application-chrome", () => ({
  getApplicationChrome: vi.fn(async () => ({ organizationName: "Org", shortName: "Org" })),
}));
vi.mock("@/src/lib/audit-request-metadata", () => ({
  getAuditRequestMetadata: vi.fn(async () => ({ ipAddress: "10.0.0.1", userAgent: "test" })),
}));
vi.mock("@/src/modules/auth/data/get-current-user", () => ({
  getCurrentUser: vi.fn(async () => {
    const u = db.users.find((x) => x.id === db.session.userId);
    if (!u) return null;
    return {
      id: u.id,
      organizationId: u.organizationId,
      firstName: u.firstName,
      lastName: u.lastName,
      isActive: u.isActive,
      mustChangePassword: false,
      employee: u.employee ? { workforceCategory: (u.employee as Row).workforceCategory } : null,
    };
  }),
}));
// Direct messages only here: no help-desk side (see unified/data/get-unified.test.ts).
vi.mock("@/src/modules/communication/helpdesk/data/get-help-desk", () => ({
  getDeskViewer: vi.fn(async () => ({ isBoard: true, desks: [], isConfidentialHandler: false, permissions: [] })),
}));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  getUserCapabilities: vi.fn(async () => {
    const perms = db.capabilities.get(db.session.userId) ?? [];
    return { can: (p: string) => perms.includes(p), canAny: (...p: string[]) => p.some((x) => perms.includes(x)) };
  }),
}));

import {
  countUnreadMessages,
  deleteConversation,
  getMessagesVersion,
  deleteOwnMessage,
  getConversation,
  getMessagingViewer,
  leaveConversation,
  listConversations,
  markConversationRead,
  type MessagingViewer,
  purgeExpiredMessages,
  sendMessage,
  setConversationMuted,
  startConversation,
} from "@/src/modules/communication/messages/services/messages-service";
import { GET as getConversationRoute } from "@/app/api/messages/conversations/[id]/route";
import { POST as sendRoute } from "@/app/api/messages/conversations/[id]/messages/route";
import { GET as badgeRoute } from "@/app/api/messages/badge/route";
import { GET as versionRoute } from "@/app/api/messages/version/route";
import { DELETE as deleteRoute } from "@/app/api/messages/conversations/[id]/messages/[messageId]/route";
import { DELETE as deleteConversationRoute } from "@/app/api/messages/conversations/[id]/route";

const ORG = "org-1";
const ALL_PERMISSIONS = ["messages.use", "administration.manage", "audit.view", "audit.export", "people.manage", "identity.role.manage"];

function addUser(id: string, first: string, opts: { board?: boolean; messages?: boolean; admin?: boolean } = {}) {
  const permissions = opts.admin ? ALL_PERMISSIONS : opts.messages === false ? [] : ["messages.use"];
  db.users.push({
    id,
    organizationId: ORG,
    firstName: first,
    lastName: "Test",
    isActive: true,
    archivedAt: null,
    _permissions: permissions,
    employee: {
      preferredName: null,
      workforceCategory: opts.board ? "BOARD" : "STAFF",
      employmentStatus: "ACTIVE",
      isArchived: false,
      position: { title: `${first} title` },
      department: { name: "Finance" },
    },
  });
  db.capabilities.set(id, permissions);
}

const viewer = (id: string): MessagingViewer => {
  const u = db.users.find((x) => x.id === id)!;
  return { userId: id, organizationId: ORG, name: `${u.firstName} ${u.lastName}` };
};

const SECRET = "Payroll cut-off: Riley's account 000123456 — confidential";
const ALL_STORED = () =>
  JSON.stringify([db.audit, db.notifications, db.notificationRecipients, db.emails], (_k, v) =>
    typeof v === "bigint" ? v.toString() : v,
  );

beforeEach(() => {
  for (const key of ["users", "settings", "conversations", "keys", "participants", "messages", "audit", "notifications", "notificationRecipients", "emails"] as const) {
    db[key].length = 0;
  }
  db.capabilities.clear();
  db.transactions.length = 0;
  db.beforeLock = null;
  db.settings.push({ organizationId: ORG, settingCode: "messages.enabled", value: { enabled: true }, status: "ACTIVE" });
  addUser("a", "Avery");
  addUser("b", "Blake");
  addUser("c", "Casey");
  addUser("admin", "Super", { admin: true });
  addUser("board", "Bo", { board: true });
  addUser("nomsg", "Nia", { messages: false });
});

describe("who may use messages", () => {
  it("nobody while the setting is off (pages and API: 404)", async () => {
    db.settings.length = 0;
    db.session.userId = "a";
    expect(await getMessagingViewer()).toBeNull();
    const response = await badgeRoute(new Request("https://x/api/messages/badge"));
    expect(response.status).toBe(404);
  });

  it("staff with messages.use when on; never Board members or people without it", async () => {
    db.session.userId = "a";
    expect(await getMessagingViewer()).toMatchObject({ userId: "a" });
    db.session.userId = "board";
    expect(await getMessagingViewer()).toBeNull();
    db.session.userId = "nomsg";
    expect(await getMessagingViewer()).toBeNull();
  });

  it("Board members and people without messages.use cannot be added", async () => {
    await expect(startConversation(viewer("a"), { participantUserIds: ["board"], body: "hi" })).rejects.toThrow(/can't receive/);
    await expect(startConversation(viewer("a"), { participantUserIds: ["nomsg"], body: "hi" })).rejects.toThrow(/can't receive/);
  });

  it("groups are capped at 12 people including the starter", async () => {
    for (let i = 0; i < 12; i += 1) addUser(`u${i}`, `User${i}`);
    const twelve = Array.from({ length: 12 }, (_, i) => `u${i}`);
    await expect(startConversation(viewer("a"), { participantUserIds: twelve, body: "hi" })).rejects.toThrow(/up to 12/);
    const eleven = twelve.slice(0, 11);
    await expect(startConversation(viewer("a"), { participantUserIds: eleven, body: "hi" })).resolves.toMatchObject({ created: true });
  });
});

describe("participants only: no admin read path", () => {
  it("a super administrator who is not a participant gets not-found everywhere", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: SECRET });
    const admin = viewer("admin");

    expect(await getConversation(admin, conversationId)).toBeNull();
    expect(await listConversations(admin)).toEqual([]);
    expect(await countUnreadMessages(admin)).toBe(0);
    for (const attempt of [
      () => sendMessage(admin, conversationId, "let me in"),
      () => markConversationRead(admin, conversationId),
      () => setConversationMuted(admin, conversationId, true),
      () => leaveConversation(admin, conversationId),
      () => deleteOwnMessage(admin, conversationId, db.messages[0]!.id as string),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ status: 404 });
    }

    // Through the HTTP API, signed in as the super administrator.
    db.session.userId = "admin";
    const context = { params: Promise.resolve({ id: conversationId }) };
    const get = await getConversationRoute(new Request(`https://x/api/messages/conversations/${conversationId}`), context);
    expect(get.status).toBe(404);
    expect(await get.text()).not.toContain("Payroll");
    const post = await sendRoute(
      new Request(`https://x/api/messages/conversations/${conversationId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "x" }),
      }),
      context,
    );
    expect(post.status).toBe(404);
    // An unknown id answers exactly the same.
    const unknown = await getConversationRoute(new Request("https://x/api/messages/conversations/nope"), {
      params: Promise.resolve({ id: "nope" }),
    });
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toBe(await (await getConversationRoute(new Request("https://x"), context)).text());
  });

  it("the participants read it; a third colleague cannot", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: SECRET });
    expect((await getConversation(viewer("b"), conversationId))?.messages.map((m) => m.body)).toEqual([SECRET]);
    expect((await getConversation(viewer("a"), conversationId))?.lockLine).toBe("Only the 2 of you can read this conversation");
    expect(await getConversation(viewer("c"), conversationId)).toBeNull();
  });

  it("someone who left a group loses access", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b", "c"], title: "Finance team", body: SECRET });
    await leaveConversation(viewer("c"), conversationId);
    expect(await getConversation(viewer("c"), conversationId)).toBeNull();
    const seenByA = await getConversation(viewer("a"), conversationId);
    expect(seenByA?.lockLine).toBe("Only the 2 of you can read this conversation");
    expect(seenByA?.messages.at(-1)).toMatchObject({ kind: "SYSTEM", body: "Casey Test left the conversation" });
  });
});

describe("encrypted at rest", () => {
  it("stores bodies and group names as ciphertext", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b", "c"], title: "Salary review group", body: SECRET });
    await sendMessage(viewer("b"), conversationId, "Second secret: 4821");
    const stored = JSON.stringify([db.conversations, db.messages, db.keys]);
    expect(stored).not.toContain("Payroll");
    expect(stored).not.toContain("000123456");
    expect(stored).not.toContain("4821");
    expect(stored).not.toContain("Salary review");
    for (const m of db.messages) expect(m.bodyCiphertext).toMatch(/^dm1:1:[A-Za-z0-9+/=]+$/);
    expect(db.conversations[0]!.titleCiphertext).toMatch(/^dm1:1:/);
    expect(db.keys[0]!.wrappedKey).toMatch(/^wk1:/);
    // …and the participants still read them.
    expect((await getConversation(viewer("c"), conversationId))?.title).toBe("Salary review group");
  });
});

describe("bodies stay out of audit, notifications and email", () => {
  it("audit rows carry metadata only; notifications say only who wrote; nothing is emailed", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b", "c"], title: "Salary review group", body: SECRET });
    await sendMessage(viewer("b"), conversationId, "Reply with 4821");
    await deleteOwnMessage(viewer("b"), conversationId, db.messages[1]!.id as string);
    await leaveConversation(viewer("c"), conversationId);

    const stored = ALL_STORED();
    expect(stored).not.toContain("Payroll");
    expect(stored).not.toContain("000123456");
    expect(stored).not.toContain("4821");
    expect(stored).not.toContain("Salary review");

    expect(db.audit.map((a) => a.action)).toEqual(["CREATE", "SEND", "DELETE", "LEAVE"]);
    expect(db.audit[0]).toMatchObject({
      moduleKey: "messages",
      entityType: "MessageConversation",
      entityId: conversationId,
      newValues: expect.objectContaining({ conversationId, senderUserId: "a", participantCount: 3 }),
    });

    expect(db.notifications.map((n) => [n.title, n.message])).toEqual([
      ["New message from Avery Test", "Open Messages to read it."],
      ["New message from Blake Test", "Open Messages to read it."],
    ]);
    expect(db.emails).toEqual([]);
  });

  it("one nudge per burst: no second notification while the first is unread; none when muted", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    await sendMessage(viewer("a"), conversationId, "two");
    expect(db.notificationRecipients.filter((r) => r.userId === "b")).toHaveLength(1);
    expect(await countUnreadMessages(viewer("b"))).toBe(2);

    await markConversationRead(viewer("b"), conversationId);
    expect(db.notificationRecipients.find((r) => r.userId === "b")).toMatchObject({ status: "READ" });
    expect(await countUnreadMessages(viewer("b"))).toBe(0);

    await setConversationMuted(viewer("b"), conversationId, true);
    await sendMessage(viewer("a"), conversationId, "three");
    expect(db.notificationRecipients.filter((r) => r.userId === "b")).toHaveLength(1);
    expect(await countUnreadMessages(viewer("b"))).toBe(0); // muted: not in the badge
    expect((await listConversations(viewer("b")))[0]).toMatchObject({ unread: 1, muted: true });
  });
});

describe("conversations", () => {
  it("reuses the one-to-one conversation whoever starts it", async () => {
    const first = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "hi" });
    const second = await startConversation(viewer("b"), { participantUserIds: ["a"], body: "hello" });
    expect(second).toEqual({ conversationId: first.conversationId, created: false });
    expect(db.conversations).toHaveLength(1);
  });

  it("shows 'Seen' once the other person has read", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "hi" });
    expect((await getConversation(viewer("a"), conversationId))?.seen).toBeNull();
    await new Promise((r) => setTimeout(r, 5));
    await markConversationRead(viewer("b"), conversationId);
    expect((await getConversation(viewer("a"), conversationId))?.seen?.label).toBe("Seen");
  });

  it("only the sender deletes their own message, at any age; a tombstone remains and the ciphertext is erased", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "oops" });
    const id = db.messages[0]!.id as string;
    await expect(deleteOwnMessage(viewer("b"), conversationId, id)).rejects.toThrow(/only messages you sent/);
    await expect(deleteOwnMessage(viewer("admin"), conversationId, id)).rejects.toMatchObject({ status: 404 });
    await deleteOwnMessage(viewer("a"), conversationId, id);
    expect(db.messages[0]).toMatchObject({ bodyCiphertext: "" });
    expect((await getConversation(viewer("b"), conversationId))?.messages[0]).toMatchObject({ body: null, deleted: true });

    // Through the API: DELETE has no body and needs no JSON content type.
    await sendMessage(viewer("a"), conversationId, "second");
    const second = db.messages.at(-1)!;
    db.session.userId = "a";
    const response = await deleteRoute(new Request("https://x", { method: "DELETE" }), {
      params: Promise.resolve({ id: conversationId, messageId: second.id as string }),
    });
    expect(response.status).toBe(200);
    expect(second.deletedAt).toBeInstanceOf(Date);
    const crossSite = await deleteRoute(new Request("https://x", { method: "DELETE", headers: { "sec-fetch-site": "cross-site" } }), {
      params: Promise.resolve({ id: conversationId, messageId: second.id as string }),
    });
    expect(crossSite.status).toBe(403);

    // Months old: still the sender's to delete.
    await sendMessage(viewer("a"), conversationId, "old one");
    const old = db.messages.at(-1)!;
    old.createdAt = new Date(Date.now() - 90 * 86_400_000);
    for (const p of db.participants) p.joinedAt = new Date(Date.now() - 100 * 86_400_000);
    await deleteOwnMessage(viewer("a"), conversationId, old.id as string);
    expect(old).toMatchObject({ bodyCiphertext: "" });
    expect(old.deletedAt).toBeInstanceOf(Date);
    const seenByB = await getConversation(viewer("b"), conversationId);
    expect(seenByB?.messages.find((m) => m.id === old.id)).toMatchObject({ body: null, deleted: true });
    expect(seenByB?.messages.map((m) => m.body)).not.toContain("old one");
  });

  it("deleting a one-to-one removes it for you only; writing again brings it back without the old history", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "old history" });
    await sendMessage(viewer("b"), conversationId, "reply");

    db.session.userId = "a";
    const response = await deleteConversationRoute(new Request("https://x", { method: "DELETE" }), {
      params: Promise.resolve({ id: conversationId }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, shredded: false });
    expect(await getConversation(viewer("a"), conversationId)).toBeNull();
    expect(await listConversations(viewer("a"))).toEqual([]);
    // B keeps everything, and still sees A's name and "the 2 of you".
    const b = await getConversation(viewer("b"), conversationId);
    expect(b?.messages.map((m) => m.body)).toEqual(["old history", "reply"]);
    expect(b).toMatchObject({ title: "Avery Test", lockLine: "Only the 2 of you can read this conversation" });
    expect(db.messages).toHaveLength(2);

    // B writes again: it comes back for A with the new message only.
    await new Promise((r) => setTimeout(r, 2));
    await sendMessage(viewer("b"), conversationId, "are you there?");
    const a = await getConversation(viewer("a"), conversationId);
    expect(a?.messages.map((m) => m.body)).toEqual(["are you there?"]);
    expect(await countUnreadMessages(viewer("a"))).toBe(1);

    // A deleting and then starting a new one with B also starts fresh.
    await deleteConversation(viewer("a"), conversationId);
    await new Promise((r) => setTimeout(r, 2));
    const again = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "fresh start" });
    expect(again.conversationId).toBe(conversationId);
    expect((await getConversation(viewer("a"), conversationId))?.messages.map((m) => m.body)).toEqual(["fresh start"]);
  });

  it("when the last person deletes it, the conversation, its messages and its data key are erased", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "to be shredded" });
    const other = await startConversation(viewer("a"), { participantUserIds: ["c"], body: "unrelated" });
    expect(await deleteConversation(viewer("a"), conversationId)).toEqual({ shredded: false });
    expect(db.keys.filter((k) => k.conversationId === conversationId)).toHaveLength(1);
    expect(await deleteConversation(viewer("b"), conversationId)).toEqual({ shredded: true });
    for (const rows of [db.conversations, db.keys, db.participants, db.messages]) {
      expect(rows.filter((r) => r.id === conversationId || r.conversationId === conversationId)).toEqual([]);
    }
    // Nothing else touched.
    expect(db.conversations.map((c) => c.id)).toEqual([other.conversationId]);
    expect(db.messages.filter((m) => m.conversationId === other.conversationId)).toHaveLength(1);
    // Audit: metadata only.
    expect(db.audit.slice(-2).map((x) => [x.action, x.entityId])).toEqual([
      ["LEAVE", conversationId],
      ["SHRED", conversationId],
    ]);
    expect(ALL_STORED()).not.toContain("to be shredded");
    // A new message between them starts a brand-new conversation.
    const next = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "new" });
    expect(next).toMatchObject({ created: true });
    expect(next.conversationId).not.toBe(conversationId);
  });

  it("groups: deleting leaves the group (others keep it and see the line); the last one out erases it", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b", "c"], body: "group" });
    await deleteConversation(viewer("a"), conversationId);
    expect(await getConversation(viewer("a"), conversationId)).toBeNull();
    expect((await getConversation(viewer("b"), conversationId))?.messages.at(-1)).toMatchObject({
      kind: "SYSTEM",
      body: "Avery Test left the conversation",
    });
    await deleteConversation(viewer("b"), conversationId);
    expect(db.conversations).toHaveLength(1);
    await deleteConversation(viewer("c"), conversationId);
    expect(db.conversations).toHaveLength(0);
    expect(db.messages).toHaveLength(0);
    expect(db.keys).toHaveLength(0);
  });

  it("nobody can delete a conversation they are not in (administrators included)", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "private" });
    await expect(deleteConversation(viewer("admin"), conversationId)).rejects.toMatchObject({ status: 404 });
    db.session.userId = "admin";
    const response = await deleteConversationRoute(new Request("https://x", { method: "DELETE" }), {
      params: Promise.resolve({ id: conversationId }),
    });
    expect(response.status).toBe(404);
    expect(db.participants.filter((p) => p.conversationId === conversationId && p.leftAt)).toEqual([]);
  });

  it("retention clears old bodies only when an administrator set a period (default keep)", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "kept" });
    const longAgo = new Date(Date.now() - 800 * 86_400_000);
    db.messages[0]!.createdAt = longAgo;
    for (const p of db.participants) p.joinedAt = longAgo;
    expect(await purgeExpiredMessages()).toEqual({ purged: 0 });
    db.settings[0]!.value = { enabled: true, retentionDays: 730 };
    expect(await purgeExpiredMessages()).toEqual({ purged: 1 });
    expect((await getConversation(viewer("b"), conversationId))?.messages[0]).toMatchObject({ body: null, purged: true });
  });
});

describe("several writers at once", () => {
  const participant = (userId: string) => db.participants.find((p) => p.userId === userId)!;

  it("every change to an existing conversation locks the conversation first", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b", "c"], body: "one" });
    const direct = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "hi" });
    db.transactions.length = 0;

    await sendMessage(viewer("a"), conversationId, "two");
    await markConversationRead(viewer("b"), conversationId);
    await deleteOwnMessage(viewer("a"), conversationId, db.messages[0]!.id as string);
    await leaveConversation(viewer("a"), conversationId); // group: leaves a line
    await deleteConversation(viewer("a"), direct.conversationId); // one-to-one
    await startConversation(viewer("a"), { participantUserIds: ["b"], body: "back" }); // reuses it
    await deleteConversation(viewer("a"), direct.conversationId);
    await deleteConversation(viewer("b"), direct.conversationId); // last one out: erased

    expect(db.transactions).toHaveLength(8);
    for (const statements of db.transactions) {
      expect(statements.length).toBeGreaterThan(1);
      expect(statements[0]).toBe("lock conversation");
    }
  });

  it("marking as read never moves the marker back behind a message sent meanwhile", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    // B's "mark as read" has looked the conversation up; B's own send gets in first.
    db.beforeLock = async () => {
      await sendMessage(viewer("b"), conversationId, "two");
    };
    await markConversationRead(viewer("b"), conversationId);
    const two = db.messages.at(-1)!;
    expect(two.senderUserId).toBe("b");
    expect(participant("b").lastReadAt).toEqual(two.createdAt);
    // Nothing moved, so the read wrote nothing more.
    expect(db.transactions.find((t) => t.includes("messageParticipant.updateMany") && !t.includes("directMessage.create"))).toEqual([
      "lock conversation",
      "messageParticipant.updateMany",
    ]);
  });

  it("a message from someone else that arrives while marking as read stays unread", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    db.beforeLock = async () => {
      await sendMessage(viewer("a"), conversationId, "two");
    };
    await markConversationRead(viewer("b"), conversationId);
    expect(participant("b").lastReadAt).toEqual(db.messages[0]!.createdAt);
    expect(await countUnreadMessages(viewer("b"))).toBe(1);
  });

  it("two sends at once keep message times strictly increasing", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    db.beforeLock = async () => {
      await sendMessage(viewer("b"), conversationId, "two");
      // As if B's clock-driven time were ahead of A's.
      const ahead = new Date(Date.now() + 5_000);
      db.messages.at(-1)!.createdAt = ahead;
      db.conversations[0]!.lastMessageAt = ahead;
    };
    await sendMessage(viewer("a"), conversationId, "three");
    const [, two, three] = db.messages.map((m) => (m.createdAt as Date).getTime());
    expect(three).toBe(two! + 1);
    expect((db.conversations[0]!.lastMessageAt as Date).getTime()).toBe(three);
  });

  it("sending answers not-found when the conversation was erased while waiting", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    db.beforeLock = () => {
      db.conversations.length = 0;
    };
    await expect(sendMessage(viewer("a"), conversationId, "two")).rejects.toMatchObject({ status: 404 });
    expect(db.messages).toHaveLength(1);
  });

  it("both people deleting at once: the second one out erases it", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    db.beforeLock = async () => {
      expect(await deleteConversation(viewer("b"), conversationId)).toEqual({ shredded: false });
    };
    expect(await deleteConversation(viewer("a"), conversationId)).toEqual({ shredded: true });
    for (const rows of [db.conversations, db.keys, db.participants, db.messages]) expect(rows).toEqual([]);
  });

  it("the last person deleting does not erase a message the other one sent meanwhile", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    await deleteConversation(viewer("a"), conversationId);
    db.beforeLock = async () => {
      await startConversation(viewer("a"), { participantUserIds: ["b"], body: "wait" });
    };
    expect(await deleteConversation(viewer("b"), conversationId)).toEqual({ shredded: false });
    expect((await getConversation(viewer("a"), conversationId))?.messages.map((m) => m.body)).toEqual(["wait"]);
  });

  it("coming back after deleting never shows the deleted messages, even when message times run ahead of the clock", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    // As if "one" had been stamped ahead of this server's clock (nextMessageTime).
    const ahead = new Date(Date.now() + 5_000);
    db.messages[0]!.createdAt = ahead;
    db.conversations[0]!.lastMessageAt = ahead;
    await deleteConversation(viewer("a"), conversationId);
    await startConversation(viewer("a"), { participantUserIds: ["b"], body: "back" });
    expect((await getConversation(viewer("a"), conversationId))?.messages.map((m) => m.body)).toEqual(["back"]);
    expect((await getConversation(viewer("b"), conversationId))?.messages.map((m) => m.body)).toEqual(["one", "back"]);
  });

  it("writing to someone who erases the conversation at that moment starts a new one", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    await deleteConversation(viewer("a"), conversationId);
    db.beforeLock = () => {
      // B's erase, granted the lock first.
      for (const rows of [db.conversations, db.keys, db.participants, db.messages]) rows.length = 0;
    };
    const next = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "hello again" });
    expect(next.created).toBe(true);
    expect(next.conversationId).not.toBe(conversationId);
    expect((await getConversation(viewer("b"), next.conversationId))?.messages.map((m) => m.body)).toEqual(["hello again"]);
  });

  it("deleting twice at once leaves a group once only", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b", "c"], body: "group" });
    db.beforeLock = async () => {
      await deleteConversation(viewer("a"), conversationId);
    };
    await expect(deleteConversation(viewer("a"), conversationId)).rejects.toMatchObject({ status: 404 });
    expect(db.messages.filter((m) => m.kind === "SYSTEM")).toHaveLength(1);
  });

  it("a deadlocked send is tried once more, with the same message id, and saved and notified once", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    await markConversationRead(viewer("b"), conversationId);
    db.transactions.length = 0;
    const notified = db.notifications.length;
    const deadlock = Object.assign(new Error("Transaction failed due to a write conflict or a deadlock."), { code: "P2034" });
    db.beforeLock = () => {
      throw deadlock;
    };
    const { messageId } = await sendMessage(viewer("a"), conversationId, "two");
    expect(db.transactions).toHaveLength(2);
    expect(db.messages.filter((m) => m.id === messageId)).toHaveLength(1);
    expect(db.messages).toHaveLength(2);
    expect(db.notifications).toHaveLength(notified + 1);
  });

  it("gives up after the second deadlock, and never retries any other error", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "one" });
    const failing = (code: string, times: number) => () => {
      if (times > 1) db.beforeLock = failing(code, times - 1);
      throw Object.assign(new Error("failed"), { code });
    };
    db.transactions.length = 0;
    db.beforeLock = failing("P2034", 2);
    await expect(sendMessage(viewer("a"), conversationId, "two")).rejects.toMatchObject({ code: "P2034" });
    expect(db.transactions).toHaveLength(2);

    db.transactions.length = 0;
    db.beforeLock = failing("P2028", 1);
    await expect(sendMessage(viewer("a"), conversationId, "two")).rejects.toMatchObject({ code: "P2028" });
    expect(db.transactions).toHaveLength(1);
    expect(db.messages).toHaveLength(1);
  });
});

describe("live updates (version markers)", () => {
  it("changes when a message arrives, is deleted or is read; never carries text", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "secret one" });
    const v0 = (await getMessagesVersion(viewer("a"), conversationId))!;
    expect(v0.conversation).toMatch(/^[0-9a-f]{16}$/);
    expect(v0.list).toMatch(/^[0-9a-f]{16}$/);

    // B reading A's message changes A's view ("seen").
    await markConversationRead(viewer("b"), conversationId);
    const v1 = (await getMessagesVersion(viewer("a"), conversationId))!;
    expect(v1.conversation).not.toBe(v0.conversation);

    // A new message from B changes it again, and A's list.
    await sendMessage(viewer("b"), conversationId, "secret two");
    const v2 = (await getMessagesVersion(viewer("a"), conversationId))!;
    expect(v2.conversation).not.toBe(v1.conversation);
    expect(v2.list).not.toBe(v1.list);

    // A deleting their message changes B's view (tombstone).
    const bBefore = (await getMessagesVersion(viewer("b"), conversationId))!;
    await deleteOwnMessage(viewer("a"), conversationId, db.messages[0]!.id as string);
    const bAfter = (await getMessagesVersion(viewer("b"), conversationId))!;
    expect(bAfter.conversation).not.toBe(bBefore.conversation);

    // Nothing changed → same markers.
    expect(await getMessagesVersion(viewer("b"), conversationId)).toEqual(bAfter);
    expect(JSON.stringify([v0, v1, v2, bAfter])).not.toContain("secret");
  });

  it("non-participants get 404 (administrators included); no conversation → list only", async () => {
    const { conversationId } = await startConversation(viewer("a"), { participantUserIds: ["b"], body: "private" });
    expect(await getMessagesVersion(viewer("admin"), conversationId)).toBeNull();
    db.session.userId = "admin";
    const denied = await versionRoute(new Request(`https://x/api/messages/version?conversation=${conversationId}`));
    expect(denied.status).toBe(404);
    const own = await versionRoute(new Request("https://x/api/messages/version"));
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ item: null });
    db.session.userId = "a";
    expect((await versionRoute(new Request(`https://x/api/messages/version?conversation=${conversationId}`))).status).toBe(200);
  });

  it("is 404 while Messages is off", async () => {
    db.settings.length = 0;
    db.session.userId = "a";
    expect((await versionRoute(new Request("https://x/api/messages/version"))).status).toBe(404);
  });
});
