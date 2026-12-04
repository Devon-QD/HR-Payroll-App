import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Unified Messages, server side, against a small in-memory database: the
 * list, the counts and the live version hashes must never reveal a
 * confidential request to anyone but its requester and its confidential
 * handler — not as a row, not in a count, not as a change in a hash.
 */
type Ticket = {
  id: string;
  organizationId: string;
  number: string;
  desk: "HR" | "ACCOUNTS" | "ASSETS";
  category: string;
  confidential: boolean;
  subject: string;
  status: string;
  priority: string;
  requesterUserId: string;
  requesterEmployeeId: string | null;
  assigneeUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  firstReplyDueAt: Date;
  resolutionDueAt: Date;
  firstRepliedAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  closeReason: string | null;
};

const db = vi.hoisted(() => ({
  tickets: [] as Ticket[],
  reads: [] as { ticketId: string; userId: string; lastReadAt: Date }[],
  archives: [] as { userId: string; kind: string; itemId: string; archivedAt: Date }[],
  deletions: [] as { userId: string; kind: string; itemId: string; deletedAt: Date }[],
  session: { userId: "hr", desks: ["HR"] as string[], confidential: false },
}));

/** Enough of Prisma's where semantics for these queries. */
function matches(row: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return (cond as Record<string, unknown>[]).some((w) => matches(row, w));
    if (key === "AND") return (cond as Record<string, unknown>[]).every((w) => matches(row, w));
    if (key === "NOT") return !matches(row, cond as Record<string, unknown>);
    const value = row[key];
    // A column the fake row doesn't set is NULL, as in the database.
    if (cond === null) return value === null || value === undefined;
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ("in" in c) return (c.in as unknown[]).includes(value);
      if ("not" in c) return value !== c.not;
      if ("gte" in c) return value instanceof Date && value >= (c.gte as Date);
      if ("gt" in c) return value instanceof Date && value > (c.gt as Date);
      return true;
    }
    return value === cond;
  });
}

vi.mock("@/lib/prisma", () => ({
  prisma: {
    helpDeskTicket: {
      findMany: vi.fn(async ({ where, take }: { where?: Record<string, unknown>; take?: number }) =>
        db.tickets.filter((t) => matches(t, where)).slice(0, take ?? 1000).map((t) => ({ ...t })),
      ),
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => db.tickets.find((t) => matches(t, where)) ?? null),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => db.tickets.find((t) => t.id === where.id) ?? null),
    },
    helpDeskTicketRead: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => db.reads.filter((r) => matches(r, where))),
      findUnique: vi.fn(async ({ where }: { where: { ticketId_userId: { ticketId: string; userId: string } } }) =>
        db.reads.find((r) => r.ticketId === where.ticketId_userId.ticketId && r.userId === where.ticketId_userId.userId) ?? null,
      ),
    },
    helpDeskMessage: { findMany: vi.fn(async () => []) },
    userArchive: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => db.archives.filter((r) => matches(r, where))),
    },
    userDeletedItem: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => db.deletions.filter((r) => matches(r, where))),
    },
  },
}));
vi.mock("@/src/modules/communication/helpdesk/services/help-desk-directory", () => ({
  userNames: vi.fn(async (ids: (string | null)[]) => new Map(ids.filter(Boolean).map((id) => [id!, `Name ${id}`]))),
  loadHolidaySet: vi.fn(async () => new Set<string>()),
  loadConfidentialHandlers: vi.fn(async () => [{ id: "conf-lead", name: "Lead" }, { id: "conf-backup", name: "Backup" }]),
  loadHelpDeskSettings: vi.fn(async () => ({ autoCloseDays: 3, targets: {}, confidentialHandlerUserIds: [] })),
  deskHandlers: vi.fn(async () => []),
}));
vi.mock("@/src/modules/communication/messages/services/messages-service", () => ({
  getMessagingViewer: vi.fn(async () => null),
  listConversations: vi.fn(async () => []),
  getMessagesVersion: vi.fn(async () => null),
}));
vi.mock("@/src/modules/auth/data/get-current-user", () => ({
  getCurrentUser: vi.fn(async () => ({ id: db.session.userId, organizationId: "org", isActive: true, mustChangePassword: false, employee: null })),
  requireCurrentUser: vi.fn(async () => ({ id: db.session.userId, organizationId: "org", employeeId: null, employee: null })),
}));
vi.mock("@/src/modules/communication/helpdesk/data/get-help-desk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/src/modules/communication/helpdesk/data/get-help-desk")>();
  return {
    ...actual,
    getDeskViewer: vi.fn(async () => ({
      userId: db.session.userId,
      organizationId: "org",
      employeeId: null,
      permissions: [
        ...db.session.desks.map((d) => `desk.${d.toLowerCase()}.handle`),
        ...(db.session.confidential ? ["desk.confidential"] : []),
      ],
      isBoard: false,
      desks: db.session.desks,
      isConfidentialHandler: db.session.confidential,
      canConfigure: false,
    })),
  };
});

import { getUnifiedVersion, getUnifiedViewer, listUnifiedRows } from "@/src/modules/communication/unified/data/get-unified";
import { filterCounts } from "@/src/modules/communication/unified/lib/unified-rules";

const T0 = new Date("2027-01-04T13:40:00.000Z");

function ticket(over: Partial<Ticket>): Ticket {
  return {
    id: "t",
    organizationId: "org",
    number: "HR-2027-0001",
    desk: "HR",
    category: "LETTERS",
    confidential: false,
    subject: "Employment letter for bank",
    status: "OPEN",
    priority: "NORMAL",
    requesterUserId: "staff",
    requesterEmployeeId: null,
    assigneeUserId: null,
    createdAt: T0,
    updatedAt: T0,
    lastActivityAt: T0,
    firstReplyDueAt: new Date(T0.getTime() + 86_400_000),
    resolutionDueAt: new Date(T0.getTime() + 3 * 86_400_000),
    firstRepliedAt: null,
    resolvedAt: null,
    closedAt: null,
    closeReason: null,
    ...over,
  };
}

function as(userId: string, desks: string[], confidential = false) {
  db.session.userId = userId;
  db.session.desks = desks;
  db.session.confidential = confidential;
}

beforeEach(() => {
  db.reads.length = 0;
  db.archives.length = 0;
  db.deletions.length = 0;
  db.tickets.length = 0;
  db.tickets.push(
    ticket({ id: "shared", number: "HR-2027-0041" }),
    ticket({ id: "grievance", number: "HR-2027-0040", category: "GRIEVANCE", confidential: true, subject: "Workplace concern", assigneeUserId: "conf-lead" }),
    ticket({ id: "accounts", number: "ACC-2027-0012", desk: "ACCOUNTS", subject: "Payslip query" }),
    ticket({ id: "own", number: "HR-2027-0050", requesterUserId: "hr", subject: "My own leave question" }),
  );
});

async function rowsFor() {
  const viewer = (await getUnifiedViewer())!;
  return { viewer, rows: await listUnifiedRows(viewer) };
}

describe("unified Messages: confidential requests", () => {
  it("an ordinary HR handler sees the shared queue and their own request, never the confidential one", async () => {
    as("hr", ["HR"]);
    const { rows } = await rowsFor();
    expect(rows.map((r) => r.id).sort()).toEqual(["own", "shared"]);
    expect(JSON.stringify(rows)).not.toContain("Workplace concern");
    expect(rows.find((r) => r.id === "own")).toMatchObject({ role: "requester" });
    expect(rows.find((r) => r.id === "shared")).toMatchObject({ role: "handler" });
  });

  it("is not counted for them either", async () => {
    as("hr", ["HR"]);
    const { rows } = await rowsFor();
    // The confidential ticket is unread for everyone; only the shared one counts.
    expect(filterCounts(rows, "hr").queue).toBe(1);
  });

  it("its assigned confidential handler sees and counts it; the backup does not", async () => {
    as("conf-lead", [], true);
    const lead = await rowsFor();
    expect(lead.rows.map((r) => r.id)).toEqual(["grievance"]);
    expect(filterCounts(lead.rows, "conf-lead").queue).toBe(1);

    as("conf-backup", [], true);
    const backup = await rowsFor();
    expect(backup.rows).toEqual([]);
  });

  it("the version hash does not move for others when a confidential request changes", async () => {
    as("hr", ["HR"]);
    const viewer = (await getUnifiedViewer())!;
    const before = await getUnifiedVersion(viewer, {});
    const g = db.tickets.find((t) => t.id === "grievance")!;
    g.updatedAt = new Date(T0.getTime() + 60_000);
    g.lastActivityAt = new Date(T0.getTime() + 60_000);
    g.status = "IN_PROGRESS";
    expect(await getUnifiedVersion(viewer, {})).toEqual(before);

    // …but it does move for its handler.
    as("conf-lead", [], true);
    const leadViewer = (await getUnifiedViewer())!;
    const leadBefore = await getUnifiedVersion(leadViewer, {});
    g.updatedAt = new Date(T0.getTime() + 120_000);
    expect(await getUnifiedVersion(leadViewer, {})).not.toEqual(leadBefore);
  });

  it("asking for a request you may not open answers 404 (null), administrators' desks included", async () => {
    as("hr", ["HR", "ACCOUNTS", "ASSETS"]);
    const viewer = (await getUnifiedViewer())!;
    expect(await getUnifiedVersion(viewer, { requestId: "grievance" })).toBeNull();
    expect(await getUnifiedVersion(viewer, { requestId: "does-not-exist" })).toBeNull();
    expect((await getUnifiedVersion(viewer, { requestId: "shared" }))?.item).toMatch(/^[0-9a-f]{16}$/);
  });

  it("the requester of a confidential request sees it as theirs", async () => {
    as("staff", []);
    const { rows } = await rowsFor();
    expect(rows.map((r) => [r.id, (r as { role: string }).role])).toEqual(
      expect.arrayContaining([
        ["grievance", "requester"],
        ["shared", "requester"],
      ]),
    );
  });
});

describe("unified Messages: desk queues", () => {
  it("a handler sees only the desks they work", async () => {
    as("acc", ["ACCOUNTS"]);
    const { viewer, rows } = await rowsFor();
    expect(viewer.queueDesks).toEqual(["ACCOUNTS"]);
    expect(rows.map((r) => r.id)).toEqual(["accounts"]);
  });

  it("staff who handle no desk see only their own requests", async () => {
    as("someone", []);
    const { viewer, rows } = await rowsFor();
    expect(viewer.queueDesks).toEqual([]);
    expect(rows).toEqual([]);
  });

  it("reading a request changes the reader's markers (and only theirs)", async () => {
    as("hr", ["HR"]);
    const viewer = (await getUnifiedViewer())!;
    const before = await getUnifiedVersion(viewer, { requestId: "shared" });
    db.reads.push({ ticketId: "shared", userId: "other-handler", lastReadAt: new Date(T0.getTime() + 1) });
    expect(await getUnifiedVersion(viewer, { requestId: "shared" })).toEqual(before);
    db.reads.push({ ticketId: "shared", userId: "hr", lastReadAt: new Date(T0.getTime() + 1) });
    const after = await getUnifiedVersion(viewer, { requestId: "shared" });
    expect(after?.item).not.toBe(before?.item);
    expect(after?.list).not.toBe(before?.list);
  });
});

describe("unified Messages: deleted from my side", () => {
  it("the requester deleting hides it for them only; the handler keeps it", async () => {
    db.deletions.push({ userId: "staff", kind: "REQUEST", itemId: "shared", deletedAt: new Date(T0.getTime() + 1_000) });
    as("staff", []);
    const mine = await rowsFor();
    expect(mine.rows.find((r) => r.id === "shared")).toMatchObject({ role: "requester", deletedForMe: true });

    as("hr", ["HR"]);
    const desk = await rowsFor();
    expect(desk.rows.find((r) => r.id === "shared")).toMatchObject({ role: "handler", deletedForMe: false });
  });

  it("the handler deleting hides it for the handler only; the requester keeps it", async () => {
    db.deletions.push({ userId: "hr", kind: "REQUEST", itemId: "shared", deletedAt: new Date(T0.getTime() + 1_000) });
    as("hr", ["HR"]);
    expect((await rowsFor()).rows.find((r) => r.id === "shared")).toMatchObject({ role: "handler", deletedForMe: true });
    as("staff", []);
    expect((await rowsFor()).rows.find((r) => r.id === "shared")).toMatchObject({ role: "requester", deletedForMe: false });
  });

  it("new activity brings it back", async () => {
    db.deletions.push({ userId: "staff", kind: "REQUEST", itemId: "shared", deletedAt: new Date(T0.getTime() + 1_000) });
    db.tickets.find((t) => t.id === "shared")!.lastActivityAt = new Date(T0.getTime() + 5_000);
    as("staff", []);
    expect((await rowsFor()).rows.find((r) => r.id === "shared")).toMatchObject({ deletedForMe: false });
  });
});

describe("unified Messages: archive", () => {
  it("archiving my request hides it under Archived for me only; the desk still sees it", async () => {
    db.archives.push({ userId: "staff", kind: "REQUEST", itemId: "shared", archivedAt: new Date(T0.getTime() + 1_000) });
    as("staff", []);
    const mine = await rowsFor();
    expect(mine.rows.find((r) => r.id === "shared")).toMatchObject({ role: "requester", archived: true });

    as("hr", ["HR"]);
    const desk = await rowsFor();
    expect(desk.rows.find((r) => r.id === "shared")).toMatchObject({ role: "handler", archived: false });
  });

  it("new activity brings an archived request back", async () => {
    db.archives.push({ userId: "staff", kind: "REQUEST", itemId: "shared", archivedAt: new Date(T0.getTime() + 1_000) });
    db.tickets.find((t) => t.id === "shared")!.lastActivityAt = new Date(T0.getTime() + 5_000);
    as("staff", []);
    const { rows } = await rowsFor();
    expect(rows.find((r) => r.id === "shared")).toMatchObject({ archived: false });
  });

  it("archiving moves the list hash (other tabs update), only for that person", async () => {
    as("staff", []);
    const viewer = (await getUnifiedViewer())!;
    const before = await getUnifiedVersion(viewer, {});
    as("hr", ["HR"]);
    const hrViewer = (await getUnifiedViewer())!;
    const hrBefore = await getUnifiedVersion(hrViewer, {});
    db.archives.push({ userId: "staff", kind: "REQUEST", itemId: "shared", archivedAt: new Date(T0.getTime() + 1_000) });
    as("staff", []);
    expect(await getUnifiedVersion(viewer, {})).not.toEqual(before);
    as("hr", ["HR"]);
    expect(await getUnifiedVersion(hrViewer, {})).toEqual(hrBefore);
  });
});
