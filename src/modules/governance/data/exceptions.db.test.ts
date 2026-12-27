/** The exception queue, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { stage } from "@/src/modules/governance/lib/fixture";
import { makeDbOrg, NOW, type Who } from "@/src/modules/governance/services/db-fixture";

vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));

describe.skipIf(!process.env.HR_TEST_DATABASE_URL)("exception queue (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("@/src/modules/governance/services/engine");
  let queue: typeof import("./exceptions");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("@/src/modules/governance/services/engine");
    queue = await import("./exceptions");
  });

  it("shows held, changed and late requests to whoever manages them, and to nobody else", async () => {
    const o = await makeDbOrg(prisma);
    const definition = await o.publish([stage({ key: "a" })]);
    const start = async (who: Who) => {
      const leave = await o.leave(who);
      await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: leave.id, definitionId: definition.id, startedByUserId: o.user[who], now: NOW }));
      return leave.id;
    };
    // Nobody is above the General Manager, so that one is held rather than skipped.
    await start("gm");
    const late = await start("ao1"), changed = await start("ao2");
    await start("sup");
    const viewer = (who: Who, permissions: string[]) => ({ userId: o.user[who], organizationId: o.organizationId, employeeId: o.employee[who], permissions });
    const names = async (v: ReturnType<typeof viewer>) => (await queue.listExceptions(v, NOW)).map((r) => [r.kind, r.employeeName]);
    expect(await names(viewer("adm", ["leave.manage"]))).toEqual([["HELD", "Gita Moore"]]);

    await prisma.workflowTask.updateMany({ where: { instance: { subjectId: late } }, data: { dueAt: new Date(NOW.getTime() - 3_600_000) } });
    const instance = await prisma.workflowInstance.findFirstOrThrow({ where: { subjectId: changed } });
    await prisma.workflowEvent.create({ data: { instanceId: instance.id, eventType: "REVIEW_NEEDED", comment: "The position moved.", createdAt: new Date(NOW.getTime() + 60_000) } });
    expect(await names(viewer("adm", ["leave.manage"]))).toEqual([["HELD", "Gita Moore"], ["REVIEW", "Ben Two"], ["LATE", "Ana One"]]);
    // Seeing the policy pages, or running appraisals, is not enough.
    expect(await names(viewer("adm", ["governance.view", "people.manage"]))).toEqual([]);
    // Nobody sorts out who signs their own request.
    expect(await names(viewer("gm", ["leave.manage"]))).toEqual([["REVIEW", "Ben Two"], ["LATE", "Ana One"]]);
    const other = await makeDbOrg(prisma);
    expect(await queue.listExceptions({ ...viewer("adm", ["leave.manage"]), organizationId: other.organizationId }, NOW)).toEqual([]);
  }, 60_000);
});
