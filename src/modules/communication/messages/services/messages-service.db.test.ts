/**
 * Direct messages under real concurrency: PostgreSQL decides who waits, so
 * the lock order can only be proven against a database.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

import type { MessagingViewer } from "./messages-service";

const url = process.env.HR_TEST_DATABASE_URL;

// No request here: the audit metadata and the notification are not under test.
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));

describe.skipIf(!url)("Direct messages at the same time (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let service: typeof import("./messages-service");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.MESSAGES_ENCRYPTION_KEY = "test-messages-key-".padEnd(48, "k");
    prisma = (await import("@/lib/prisma")).prisma;
    service = await import("./messages-service");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Messages ${code}` } });
    const permission = await prisma.permission.upsert({
      where: { code: "messages.use" },
      update: {},
      create: { code: "messages.use", name: "Use messages", moduleKey: "messages" },
    });
    const role = await prisma.role.create({ data: { organizationId: org.id, code: `M${code}`, name: `Messages ${code}` } });
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    const person = async (firstName: string): Promise<MessagingViewer> => {
      const user = await prisma.user.create({
        data: { organizationId: org.id, email: `${firstName}-${code}@example.test`, firstName, lastName: "Tester" },
      });
      await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, status: "ACTIVE" } });
      return { userId: user.id, organizationId: org.id, name: `${firstName} Tester` };
    };
    const [a, b] = [await person("Avery"), await person("Blake")];
    const { conversationId } = await service.startConversation(a, { participantUserIds: [b.userId], body: "start" });
    return { a, b, conversationId };
  }

  it("sending while the same person's open chat marks itself read: every message is saved, the marker never goes back", async () => {
    const { a, b, conversationId } = await setup();
    const rounds = 60;
    const deadlocks: unknown[] = [];
    const note = (error: unknown) => void deadlocks.push(error);
    let highest = 0;
    for (let i = 0; i < rounds; i += 1) {
      await Promise.all([
        service.sendMessage(a, conversationId, `a ${i}`).catch(note),
        service.sendMessage(b, conversationId, `b ${i}`).catch(note),
        service.markConversationRead(a, conversationId).catch(note),
        service.markConversationRead(b, conversationId).catch(note),
        service.markConversationRead(b, conversationId).catch(note),
      ]);
      const mine = await prisma.messageParticipant.findFirstOrThrow({ where: { conversationId, userId: b.userId } });
      expect(mine.lastReadAt!.getTime()).toBeGreaterThanOrEqual(highest);
      highest = mine.lastReadAt!.getTime();
    }
    expect(deadlocks).toEqual([]);
    const messages = await prisma.directMessage.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
    expect(messages).toHaveLength(1 + rounds * 2);
    // Strictly increasing times, and the conversation points at the newest.
    expect(new Set(messages.map((m) => m.createdAt.getTime())).size).toBe(messages.length);
    const conversation = await prisma.messageConversation.findUniqueOrThrow({ where: { id: conversationId } });
    expect(conversation.lastMessageAt).toEqual(messages.at(-1)!.createdAt);
  }, 120_000);

  it("both people deleting at once always erases the conversation", async () => {
    for (let i = 0; i < 25; i += 1) {
      const { a, b, conversationId } = await setup();
      const results = await Promise.all([service.deleteConversation(a, conversationId), service.deleteConversation(b, conversationId)]);
      expect(results.map((r) => r.shredded).sort()).toEqual([false, true]);
      expect(await prisma.messageConversation.count({ where: { id: conversationId } })).toBe(0);
      expect(await prisma.messageConversationKey.count({ where: { conversationId } })).toBe(0);
      expect(await prisma.directMessage.count({ where: { conversationId } })).toBe(0);
    }
  }, 120_000);

  it("writing again while the last person deletes never loses the message", async () => {
    for (let i = 0; i < 40; i += 1) {
      const { a, b, conversationId } = await setup();
      await service.deleteConversation(a, conversationId);
      const [sent] = await Promise.all([
        service.startConversation(a, { participantUserIds: [b.userId], body: "still here?" }),
        // Spread the delete over the start's several steps.
        new Promise((resolve) => setTimeout(resolve, i % 10)).then(() => service.deleteConversation(b, conversationId)),
      ]);
      const seen = await service.getConversation(a, sent.conversationId);
      expect(seen?.messages.map((m) => m.body)).toEqual(["still here?"]);
    }
  }, 120_000);

  it("sending, deleting a message and erasing the conversation at once never deadlock", async () => {
    for (let i = 0; i < 25; i += 1) {
      const { a, b, conversationId } = await setup();
      const { messageId } = await service.sendMessage(a, conversationId, "mine");
      await service.deleteConversation(b, conversationId);
      // A is the last one in: deleting erases it while A's other tab writes.
      const results = await Promise.allSettled([
        service.deleteOwnMessage(a, conversationId, messageId),
        service.deleteConversation(a, conversationId),
        service.markConversationRead(a, conversationId),
      ]);
      for (const r of results) {
        if (r.status === "rejected") expect(r.reason).toMatchObject({ name: "MessagesError", status: 404 });
      }
    }
  }, 120_000);
});
