/**
 * Leaving: equipment kept in step with the register, a login that closes on
 * its day, and handing over what somebody approves.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import type { ExceptionKind } from "@/src/modules/assets/lib/exit-assets";
import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Leaving (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let cases: typeof import("./employee-lifecycle-cases");
  let engine: typeof import("./lifecycle-tasks");
  let access: typeof import("./exit-access");
  let news: typeof import("./exit-news");
  let hand: typeof import("./exit-handover");
  let equipment: typeof import("@/src/modules/assets/services/exit-assets");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    cases = await import("./employee-lifecycle-cases");
    engine = await import("./lifecycle-tasks");
    access = await import("./exit-access");
    news = await import("./exit-news");
    hand = await import("./exit-handover");
    equipment = await import("@/src/modules/assets/services/exit-assets");
  });

  async function setup(input: { held?: number; open?: boolean } & Partial<Parameters<typeof cases.openEmployeeOffboardingCase>[0]> = {}) {
    const { held = 0, open = true, ...over } = input;
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Leaving ${code}` } });
    const user = (n: string, employeeId?: string) =>
      prisma.user.create({ data: { organizationId: org.id, employeeId, email: `${n}-${code}@example.test`, firstName: n, lastName: "Reid", isActive: true, status: "ACTIVE" } });
    const person = (n: string) => prisma.employee.create({ data: { organizationId: org.id, employeeNumber: `${n}${code}`, firstName: n, lastName: "Tester", employmentType: "PERMANENT", hireDate: day("2026-06-15") } });
    const [ana, omar] = [await person("Ana"), await person("Omar")];
    const [hr, self] = [await user("hana"), await user("ana", ana.id)];
    await prisma.userSession.create({ data: { userId: self.id, expiresAt: new Date(Date.now() + 3_600_000) } });
    const actor = (u: { id: string; employeeId: string | null }) => ({ userId: u.id, employeeId: u.employeeId, organizationId: org.id });
    let n = 0;
    const asset = (category: "COMPUTER_EQUIPMENT" | "FURNITURE" = "COMPUTER_EQUIPMENT") =>
      prisma.asset.create({ data: { organizationId: org.id, assetNumber: `A${code}-${(n += 1)}`, category, assetType: "LAPTOP", condition: "GOOD", status: "AVAILABLE" } });
    /** What the assign action does inside its transaction. */
    const give = (assetId: string, to = ana.id) =>
      prisma.$transaction(async (tx) => {
        await tx.assetAssignment.updateMany({ where: { assetId, returnedAt: null }, data: { returnedAt: new Date() } });
        await tx.assetAssignment.create({ data: { organizationId: org.id, assetId, employeeId: to, assignmentType: "ISSUE", assignedAt: new Date() } });
        await tx.asset.update({ where: { id: assetId }, data: { assignedEmployeeId: to, status: "ASSIGNED" } });
        await equipment.receiveWhileLeaving(tx, org.id, to);
      });
    const take = async (assetId: string, status: "AVAILABLE" | "AWAITING_CHECK" | "LOST" = "AVAILABLE") => {
      await prisma.assetAssignment.updateMany({ where: { assetId, returnedAt: null }, data: { returnedAt: new Date() } });
      await prisma.asset.update({ where: { id: assetId }, data: { assignedEmployeeId: null, status } });
    };
    const heldIds: string[] = [];
    for (let i = 0; i < held; i += 1) { const a = await asset(); await give(a.id); heldIds.push(a.id); }
    const caseId = open ? (await cases.openEmployeeOffboardingCase({ organizationId: org.id, employeeId: ana.id, openedByUserId: hr.id, lastWorkingDate: day("2026-12-18"), ...over })).id : "";
    const row = () => prisma.employeeOffboardingCase.findUniqueOrThrow({ where: { id: caseId } });
    const items = () => prisma.exitAssetItem.findMany({ where: { caseId }, orderBy: { assetNumber: "asc" } });
    const item = (assetId: string) => prisma.exitAssetItem.findUniqueOrThrow({ where: { caseId_assetId: { caseId, assetId } } });
    const task = (c: "RETURN_ASSETS" | "REVOKE_ACCESS") => prisma.employeeOffboardingTask.findFirstOrThrow({ where: { caseId, code: c } });
    const finish = async (c: Parameters<typeof task>[0]) => cases.completeOffboardingTask({ taskId: (await task(c)).id, completedByUserId: hr.id, checkAccountChange: async () => null });
    const reconcile = () => engine.reconcileCase("offboarding", caseId);
    const login = () => prisma.user.findUniqueOrThrow({ where: { id: self.id }, include: { sessions: true } });
    const except = async (assetId: string, kind: ExceptionKind | null, by = actor(hr)) => equipment.setExitException(by, { itemId: (await item(assetId)).id, kind, reason: "Agreed with the manager." });
    return { org, ana, omar, hr, self, actor, asset, give, take, heldIds, caseId, row, items, item, task, finish, reconcile, login, except };
  }

  describe("equipment", () => {
    it("starts from the register, whatever their onboarding said, and needs no reason to start", async () => {
      const s = await setup({ held: 2 });
      expect(await s.items()).toMatchObject([{ atStart: true, state: "OPEN", conditionAtStart: "GOOD" }, { atStart: true, state: "OPEN" }]);
      // Nobody is told about what they already had.
      await news.tellExitNews();
      expect(await prisma.notification.count({ where: { relatedId: s.caseId } })).toBe(0);
    });

    it("adds what they are given after it started, tells HR once, and follows a replacement", async () => {
      const s = await setup({ held: 1 });
      const [old] = s.heldIds;
      const replacement = await s.asset();
      await s.take(old!, "AWAITING_CHECK");
      await s.give(replacement.id);
      await s.reconcile();
      expect(await s.item(replacement.id)).toMatchObject({ atStart: false, state: "OPEN" });
      expect(await s.item(old!)).toMatchObject({ state: "CHECKING", atStart: true });
      await news.tellExitNews();
      await news.tellExitNews();
      const told = await prisma.notification.findMany({ where: { relatedId: s.caseId }, include: { recipients: true } });
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({ title: "A leaver has been given equipment" });
      expect(told[0]!.recipients.map((r) => r.userId)).toEqual([s.hr.id]);
      await prisma.asset.update({ where: { id: old! }, data: { status: "AVAILABLE" } });
      await s.reconcile();
      expect(await s.item(old!)).toMatchObject({ state: "CLEARED", outcome: "Returned" });
    });

    it("settles the return task itself, then needs it again if something is given back", async () => {
      const s = await setup({ held: 1 });
      await s.take(s.heldIds[0]!);
      await s.reconcile();
      expect(await s.task("RETURN_ASSETS")).toMatchObject({ status: "COMPLETED", settledBySystem: true });
      await s.give(s.heldIds[0]!);
      await s.reconcile();
      expect((await s.task("RETURN_ASSETS")).status).toBe("PENDING");
      expect(await s.item(s.heldIds[0]!)).toMatchObject({ state: "OPEN", timesReopened: 1, clearedAt: null });
    });

    it("never clears somebody while an item is outstanding, whichever way the task is closed", async () => {
      const s = await setup({ held: 1 });
      for (const t of await prisma.employeeOffboardingTask.findMany({ where: { caseId: s.caseId } })) {
        await cases.completeOffboardingTask({ taskId: t.id, completedByUserId: s.hr.id, checkAccountChange: async () => null });
      }
      expect((await s.row()).status).toBe("OPEN");
      expect((await s.task("RETURN_ASSETS")).status).toBe("PENDING");
      expect(await engine.waiveTask("offboarding", s.actor(s.hr), { taskId: (await s.task("RETURN_ASSETS")).id, reason: "Not needed" })).toMatchObject({ ok: false });
      // Their login closed all the same.
      expect((await s.login()).isActive).toBe(false);
    });

    it("clears with an exception, which names who allowed it, and not by the leaver", async () => {
      const s = await setup({ held: 1 });
      const [id] = s.heldIds;
      expect(await s.except(id!, "KEEPS", s.actor(s.self))).toMatchObject({ ok: false });
      expect(await s.except(id!, "KEEPS", { ...s.actor(s.hr), organizationId: "other" })).toMatchObject({ ok: false });
      expect(await s.except(id!, "KEEPS")).toMatchObject({ ok: true });
      await s.reconcile();
      expect(await s.item(id!)).toMatchObject({ state: "EXCEPTION", exceptionByUserId: s.hr.id, exceptionKind: "KEEPS" });
      expect((await s.task("RETURN_ASSETS")).status).toBe("COMPLETED");
      // The register still says who has it.
      expect((await prisma.asset.findUniqueOrThrow({ where: { id: id! } })).assignedEmployeeId).toBe(s.ana.id);
      expect(await s.except(id!, null)).toMatchObject({ ok: true });
      await s.reconcile();
      expect((await s.task("RETURN_ASSETS")).status).toBe("PENDING");
    });

    it("keeps a missing item outstanding until somebody decides", async () => {
      const s = await setup({ held: 1 });
      await s.take(s.heldIds[0]!, "LOST");
      await s.reconcile();
      expect(await s.item(s.heldIds[0]!)).toMatchObject({ state: "MISSING", outcome: "Marked lost" });
      expect((await s.task("RETURN_ASSETS")).status).toBe("PENDING");
      await s.except(s.heldIds[0]!, "MISSING");
      await s.reconcile();
      expect((await s.task("RETURN_ASSETS")).status).toBe("COMPLETED");
    });

    it("adds a return task when the template has none, and respects one waived before anything new was given", async () => {
      const s = await setup();
      await prisma.employeeOffboardingTask.deleteMany({ where: { caseId: s.caseId, code: "RETURN_ASSETS" } });
      await s.reconcile();
      expect(await prisma.employeeOffboardingTask.count({ where: { caseId: s.caseId, code: "RETURN_ASSETS" } })).toBe(0);
      await s.give((await s.asset()).id);
      await s.reconcile();
      expect(await s.task("RETURN_ASSETS")).toMatchObject({ status: "PENDING", mandatory: true });

      const w = await setup({ held: 1 });
      const waived = await w.task("RETURN_ASSETS");
      // As a case from before this version could have it.
      await prisma.employeeOffboardingTask.update({ where: { id: waived.id }, data: { status: "SKIPPED", waivedAt: new Date(), waivedReason: "Agreed", waivedByUserId: w.hr.id } });
      await w.reconcile();
      expect((await w.task("RETURN_ASSETS")).status).toBe("SKIPPED");
      await w.give((await w.asset()).id);
      await w.reconcile();
      expect((await w.task("RETURN_ASSETS")).status).toBe("PENDING");
    });

    it("cannot be bypassed by an issue at the same moment, or after the exit is finished", async () => {
      for (let i = 0; i < 6; i += 1) {
        const s = await setup();
        const extra = await s.asset();
        const open = await prisma.employeeOffboardingTask.findMany({ where: { caseId: s.caseId, status: "PENDING" }, orderBy: { sortOrder: "asc" } });
        for (const t of open.slice(0, -1)) await cases.completeOffboardingTask({ taskId: t.id, completedByUserId: s.hr.id, checkAccountChange: async () => null });
        const [, given] = await Promise.allSettled([
          cases.completeOffboardingTask({ taskId: open.at(-1)!.id, completedByUserId: s.hr.id, checkAccountChange: async () => null }),
          s.give(extra.id),
        ]);
        const finished = (await s.row()).status === "COMPLETED";
        const holds = (await prisma.asset.findUniqueOrThrow({ where: { id: extra.id } })).assignedEmployeeId === s.ana.id;
        expect(finished && holds).toBe(false);
        expect(given.status === "rejected").toBe(finished);
        if (finished) await expect(s.give(extra.id)).rejects.toThrow("Their exit is finished");
        else {
          await s.reconcile();
          expect((await s.row()).status).toBe("OPEN");
        }
      }
    });

    it("leaves everybody else alone", async () => {
      const s = await setup({ open: false, held: 1 });
      expect(await prisma.exitAssetItem.count({ where: { assetId: s.heldIds[0]! } })).toBe(0);
      expect(await prisma.employeeOffboardingCase.count({ where: { organizationId: s.org.id } })).toBe(0);
    });
  });

  describe("login", () => {
    it("closes after the day, not on it, with equipment still out, and only once", async () => {
      const s = await setup({ held: 1, accessEndsOn: day("2026-12-18"), accessFollowsLastDay: true });
      await access.closeDueLogins("2026-12-18");
      expect((await s.login()).isActive).toBe(true);
      await access.closeDueLogins("2026-12-19");
      const user = await s.login();
      expect(user).toMatchObject({ isActive: false, status: "DISABLED" });
      expect(user.sessions.every((x) => x.revokedAt)).toBe(true);
      expect(await s.task("REVOKE_ACCESS")).toMatchObject({ status: "COMPLETED", settledBySystem: true, completedByUserId: null });
      expect(await s.row()).toMatchObject({ status: "OPEN", accessProblem: null });
      const closedAt = (await s.row()).accessClosedAt!;
      await access.closeDueLogins("2026-12-20");
      expect((await s.row()).accessClosedAt).toEqual(closedAt);
      expect(await prisma.auditEvent.count({ where: { entityId: s.caseId, action: "CLOSE_ACCESS" } })).toBe(1);
      expect(await prisma.notification.count({ where: { relatedId: s.caseId, title: "A leaver's login was closed" } })).toBe(1);
    });

    it("does nothing to a case where nobody chose a day, or that was cancelled", async () => {
      const s = await setup();
      const c = await setup({ accessEndsOn: day("2026-12-18") });
      await cases.cancelEmployeeOffboardingCase({ caseId: c.caseId, organizationId: c.org.id, cancelledByUserId: c.hr.id });
      await access.closeDueLogins("2027-12-31");
      expect((await s.login()).isActive).toBe(true);
      expect((await c.login()).isActive).toBe(true);
    });

    it("moves with the last day, and a login already closed stays closed", async () => {
      const s = await setup({ accessEndsOn: day("2026-12-18"), accessFollowsLastDay: true });
      expect(await engine.changeCaseDate("offboarding", s.actor(s.hr), { caseId: s.caseId, date: "2027-01-15" })).toMatchObject({ ok: true });
      expect((await s.row()).accessEndsOn).toEqual(day("2027-01-15"));
      await access.closeDueLogins("2027-01-16");
      const later = await engine.changeCaseDate("offboarding", s.actor(s.hr), { caseId: s.caseId, date: "2027-02-15" });
      expect(later.message).toContain("already closed");
      expect((await s.login()).isActive).toBe(false);
      // Withdrawn after that: still closed until an administrator opens it.
      expect(await cases.cancelEmployeeOffboardingCase({ caseId: s.caseId, organizationId: s.org.id, cancelledByUserId: s.hr.id })).toMatchObject({ accessRevoked: true });
      expect((await s.login()).isActive).toBe(false);
    });

    it("still closes when the rest of the exit is finished, unless they were taken on again", async () => {
      const finished = async (back: boolean) => {
        const s = await setup({ accessEndsOn: day("2026-12-18") });
        await prisma.employeeOffboardingCase.update({ where: { id: s.caseId }, data: { status: "COMPLETED", completedAt: new Date(Date.now() - 60_000) } });
        if (back) await prisma.employmentContract.create({ data: { employeeId: s.ana.id, contractType: "PERMANENT", status: "ACTIVE", isCurrent: true, startDate: day("2027-01-01"), jobTitle: "Clerk", baseSalary: 1000 } });
        await access.closeDueLogins("2026-12-19");
        return (await s.login()).isActive;
      };
      expect(await finished(false)).toBe(false);
      expect(await finished(true)).toBe(true);
    });

    it("leaves an administrator's account open, and tells HR once", async () => {
      const s = await setup({ accessEndsOn: day("2026-12-18") });
      const role = await prisma.role.create({ data: { organizationId: s.org.id, code: "SYSTEM_ADMINISTRATOR", name: "System administrator" } });
      await prisma.userRole.create({ data: { userId: s.self.id, roleId: role.id } });
      await access.closeDueLogins("2026-12-19");
      await access.closeDueLogins("2026-12-20");
      expect((await s.login()).isActive).toBe(true);
      expect((await s.row()).accessProblem).toContain("system administrator");
      expect(await prisma.notification.count({ where: { relatedId: s.caseId, severity: "CRITICAL" } })).toBe(1);
      expect(await access.setAccessEnd(s.actor(s.hr), s.caseId, { when: "LAST_DAY" })).toMatchObject({ ok: false });
    });

    it("is set by HR of the same organisation, never for yourself", async () => {
      const s = await setup();
      expect(await access.setAccessEnd(s.actor(s.self), s.caseId, { when: "LAST_DAY" })).toMatchObject({ ok: false });
      expect(await access.setAccessEnd({ ...s.actor(s.hr), organizationId: "other" }, s.caseId, { when: "LAST_DAY" })).toMatchObject({ ok: false });
      expect(await access.setAccessEnd(s.actor(s.hr), s.caseId, { when: "DAY", day: "2020-01-01" })).toMatchObject({ ok: false });
      expect(await access.setAccessEnd(s.actor(s.hr), s.caseId, { when: "LAST_DAY" })).toMatchObject({ ok: true });
      expect(await s.row()).toMatchObject({ accessEndsOn: day("2026-12-18"), accessFollowsLastDay: true, accessSetByUserId: s.hr.id });
      expect(await access.setAccessEnd(s.actor(s.hr), s.caseId, { when: "BY_HAND" })).toMatchObject({ ok: true });
      expect((await s.row()).accessEndsOn).toBeNull();
    });
  });

  it("gives the employee's own tasks to HR after a death in service", async () => {
    const s = await setup({ open: false });
    const admin = await import("./lifecycle-template-admin");
    const saved = await admin.publishTemplate(s.actor(s.hr), {
      id: null, kind: "offboarding", name: "With their part", match: null, isDefault: false, expectedVersion: 0,
      tasks: [{ taskKey: "theirs", code: null, label: "Fill in the exit form", instructions: null, mandatory: true, neededBy: "COMPLETION", ownerKind: "EMPLOYEE", ownerId: null, requirementKeys: [], dependsOn: [], needsCheck: false, waivable: true, dueAnchor: null, dueOffsetDays: null }],
    });
    if (!saved.ok) throw new Error(saved.message);
    const opened = await cases.openEmployeeOffboardingCase({ organizationId: s.org.id, employeeId: s.ana.id, openedByUserId: s.hr.id, templateId: saved.id, reasonCode: "DEATH_IN_SERVICE" });
    expect(await prisma.employeeOffboardingTask.findFirstOrThrow({ where: { caseId: opened.id, taskKey: "theirs" } })).toMatchObject({ ownerKind: null, assigneeUserId: s.hr.id });
  });

  describe("handing over", () => {
    const all = () => true;

    async function officer() {
      const o = await makeDbOrg(prisma);
      const actor = { userId: o.user.adm, employeeId: o.employee.adm, organizationId: o.organizationId };
      const { organizationId } = o;
      await prisma.governanceRule.create({ data: { organizationId, kind: "RELATIONSHIP", contextCode: "administrative", scopeType: "EMPLOYEE", scopeId: o.employee.ao1, targetUserId: o.user.sup, effectiveFrom: day("2026-01-01"), createdByUserId: o.user.gm } });
      await prisma.signingAuthority.create({ data: { organizationId, reference: "SA-2026-0001", name: "Leave", holderType: "USER", holderId: o.user.sup, actions: ["APPROVE"], requestTypes: ["*"], scopeType: "ORGANIZATION", effectiveFrom: day("2026-01-01"), grantedByUserId: o.user.gm } });
      const group = await prisma.authorityGroup.create({ data: { organizationId, code: "GRP-001", name: "Committee", members: { create: [{ userId: o.user.sup, isChair: true, effectiveFrom: day("2026-01-01") }, { userId: o.user.gm, effectiveFrom: day("2026-01-01") }] } } });
      await prisma.workflowBackupApprover.create({ data: { organizationId, subjectEmployeeId: o.employee.ao2, backupUserId: o.user.sup, workflowKey: "leave", createdByUserId: o.user.gm } });
      await prisma.employeeOnboardingCase.create({ data: { organizationId, employeeId: o.employee.ao2, ownerUserId: o.user.sup, caseNumber: `ONB-${o.code}` } });
      const move = async (kind: (typeof hand.HANDOVER_KINDS)[number], to = o.user.fin, over: { can?: (p: string) => boolean; as?: typeof actor; ids?: string[] } = {}) => {
        const view = await hand.getHandover(organizationId, o.employee.sup, all);
        const itemIds = over.ids ?? view.groups.find((g) => g.kind === kind)?.items.map((i) => i.id) ?? [];
        return hand.moveResponsibilities(over.as ?? actor, over.can ?? all, { employeeId: o.employee.sup, kind, itemIds, toUserId: to, reason: "They are leaving." });
      };
      return { ...o, actor, group, move };
    }

    it("lists what is in their name, who reports to them, and whose leave would change", async () => {
      const o = await officer();
      const view = await hand.getHandover(o.organizationId, o.employee.sup, all);
      expect(view.groups.map((g) => [g.kind, g.count])).toEqual([["rules", 1], ["authorities", 1], ["groups", 1], ["backups", 1], ["cases", 1]]);
      expect(view.total).toBe(5);
      expect(view.reports.map((r) => r.name)).toEqual(["Ana One"]);
      expect(await hand.countHandover(o.organizationId, o.employee.sup)).toBe(5);
      expect(await hand.countHandover(o.organizationId, o.employee.ao1)).toBe(0);
      const limited = await hand.getHandover(o.organizationId, o.employee.sup, (p) => p === "people.manage");
      expect(limited.groups.filter((g) => g.canMove).map((g) => g.kind)).toEqual(["backups", "cases"]);
    });

    it("counts leave waiting for them, which is moved on its own page", async () => {
      const o = await officer();
      const request = await o.leave("ao1");
      await prisma.leaveApprovalStep.create({ data: { leaveRequestId: request.id, stepNumber: 1, approverUserId: o.user.sup } });
      const view = await hand.getHandover(o.organizationId, o.employee.sup, all);
      expect(view.groups.find((g) => g.kind === "leave")).toMatchObject({ count: 1, canMove: false, items: [{ label: "Ana One" }] });
      expect(await o.move("leave")).toMatchObject({ ok: false });
    });

    it("moves each to the person chosen, and keeps what came before", async () => {
      const o = await officer();
      for (const kind of ["rules", "authorities", "groups", "backups", "cases"] as const) expect(await o.move(kind)).toMatchObject({ ok: true });
      expect((await hand.getHandover(o.organizationId, o.employee.sup, all)).total).toBe(0);
      const rules = await prisma.governanceRule.findMany({ where: { organizationId: o.organizationId }, orderBy: { createdAt: "asc" } });
      expect(rules.map((r) => r.targetUserId)).toEqual([o.user.sup, o.user.fin]);
      expect(rules[0]!.effectiveTo).not.toBeNull();
      const held = await prisma.signingAuthority.findMany({ where: { organizationId: o.organizationId }, orderBy: { createdAt: "asc" } });
      expect(held.map((a) => [a.holderId, a.revokedAt != null])).toEqual([[o.user.sup, true], [o.user.fin, false]]);
      const members = await prisma.authorityGroupMember.findMany({ where: { groupId: o.group.id, endedAt: null } });
      expect(members.find((m) => m.userId === o.user.fin)).toMatchObject({ isChair: true });
      expect(members.some((m) => m.userId === o.user.gm)).toBe(true);
      expect(await prisma.workflowBackupApprover.count({ where: { organizationId: o.organizationId } })).toBe(2);
      expect(await prisma.auditEvent.count({ where: { entityId: o.employee.sup, action: "HAND_OVER", userId: o.user.adm } })).toBe(2);
    });

    it("refuses the wrong person, permission, organisation or an old screen", async () => {
      const o = await officer();
      const other = await makeDbOrg(prisma);
      expect(await o.move("rules", o.user.fin, { can: () => false })).toMatchObject({ ok: false });
      expect(await o.move("rules", o.user.sup)).toMatchObject({ ok: false });
      expect(await o.move("rules", other.user.fin)).toMatchObject({ ok: false });
      expect(await o.move("rules", o.user.ao1)).toMatchObject({ ok: false });
      expect(await o.move("backups", o.user.ao2)).toMatchObject({ ok: false });
      expect(await o.move("authorities", o.user.adm)).toMatchObject({ ok: false });
      expect(await o.move("cases", o.user.fin, { as: { ...o.actor, userId: o.user.sup, employeeId: o.employee.sup } })).toMatchObject({ ok: false });
      expect(await o.move("cases", o.user.fin, { ids: ["gone"] })).toMatchObject({ ok: false });
      await cases.openEmployeeOffboardingCase({ organizationId: o.organizationId, employeeId: o.employee.fin, openedByUserId: o.user.adm });
      expect((await o.move("cases", o.user.fin)).message).toContain("leaving too");
      expect((await hand.getHandover(o.organizationId, o.employee.sup, all)).total).toBe(5);
    });

    it("adds a hand-over task to the exit, which closes when nothing is left", async () => {
      const o = await officer();
      const { id } = await cases.openEmployeeOffboardingCase({ organizationId: o.organizationId, employeeId: o.employee.sup, openedByUserId: o.user.adm, holdsResponsibilities: true });
      const task = () => prisma.employeeOffboardingTask.findFirstOrThrow({ where: { caseId: id, taskKey: "hand_over" } });
      await engine.reconcileCase("offboarding", id);
      expect((await task()).status).toBe("PENDING");
      for (const kind of ["rules", "authorities", "groups", "backups", "cases"] as const) await o.move(kind);
      await engine.reconcileCase("offboarding", id);
      expect(await task()).toMatchObject({ status: "COMPLETED", settledBySystem: true });
    });
  });
});
