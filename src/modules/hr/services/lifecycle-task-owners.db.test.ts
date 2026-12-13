/**
 * Who a lifecycle task belongs to, and what they may do without HR rights.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Lifecycle task owners (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let owners: typeof import("./lifecycle-task-owners");
  let remind: typeof import("./notify-lifecycle-task-reminders").notifyLifecycleTaskReminders;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    owners = await import("./lifecycle-task-owners");
    remind = (await import("./notify-lifecycle-task-reminders")).notifyLifecycleTaskReminders;
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Owners ${code}` } });
    const department = (name: string) => prisma.department.create({ data: { organizationId: org.id, name } });
    const [stores, finance] = await Promise.all([department("Stores"), department("Finance")]);
    const role = await prisma.role.create({ data: { organizationId: org.id, code: "ICT", name: "ICT officer" } });
    const person = async (name: string, departmentId: string | null, login = true) => {
      const employee = await prisma.employee.create({ data: { organizationId: org.id, employeeNumber: `${name}${code}`, firstName: name, lastName: "Reid", employmentType: "PERMANENT", hireDate: new Date("2026-01-05") } });
      if (departmentId) await prisma.employeeAssignment.create({ data: { employeeId: employee.id, departmentId, startDate: new Date("2026-01-05") } });
      const user = login ? await prisma.user.create({ data: { organizationId: org.id, employeeId: employee.id, email: `${name}-${code}@example.test`, firstName: name, lastName: "Reid", isActive: true, status: "ACTIVE" } }) : null;
      return { employeeId: employee.id, userId: user?.id ?? "", organizationId: org.id };
    };
    const [hr, storesA, storesB, accountant, ict, joiner] = await Promise.all([
      person("Hana", null), person("Sam", stores.id), person("Sue", stores.id), person("Fay", finance.id), person("Ian", finance.id), person("Ana", stores.id),
    ]);
    await prisma.userRole.create({ data: { userId: ict.userId, roleId: role.id } });
    const open = await prisma.employeeOnboardingCase.create({ data: { organizationId: org.id, employeeId: joiner.employeeId, ownerUserId: hr.userId } });
    const task = (label: string, over: object = {}) =>
      prisma.employeeOnboardingTask.create({ data: { caseId: open.id, taskKey: label, label, dueAt: new Date(Date.now() - 86_400_000), ...over } });
    const seen = async (who: typeof hr) => {
      const where = owners.ownedTaskWhere(await owners.loadOwnerScope(who));
      return (await prisma.employeeOnboardingTask.findMany({ where: { AND: where, caseId: open.id }, orderBy: { label: "asc" } })).map((t) => t.label);
    };
    const read = (id: string) => prisma.employeeOnboardingTask.findUniqueOrThrow({ where: { id } });
    return { org, stores, finance, role, person, hr, storesA, storesB, accountant, ict, joiner, task, seen, read };
  }

  it("shows each task only to the people who own it", async () => {
    const s = await setup();
    await s.task("employee", { ownerKind: "EMPLOYEE" });
    await s.task("ict", { ownerKind: "ROLE", ownerId: s.role.id });
    await s.task("stores", { ownerKind: "DEPARTMENT", ownerId: s.stores.id });
    await s.task("sue only", { ownerKind: "DEPARTMENT", ownerId: s.stores.id, assigneeUserId: s.storesB.userId });
    await s.task("hr", { assigneeUserId: s.hr.userId });
    expect(await s.seen(s.storesA)).toEqual(["stores"]);
    expect(await s.seen(s.storesB)).toEqual(["stores", "sue only"]);
    expect(await s.seen(s.ict)).toEqual(["ict"]);
    expect(await s.seen(s.accountant)).toEqual([]);
    // In Stores, but the task is about them.
    expect(await s.seen(s.joiner)).toEqual(["employee"]);
    expect(await s.seen(s.hr)).toEqual(["hr"]);
  });

  it("stops when they leave the department, or the role ends", async () => {
    const s = await setup();
    await s.task("stores", { ownerKind: "DEPARTMENT", ownerId: s.stores.id });
    await s.task("ict", { ownerKind: "ROLE", ownerId: s.role.id });
    await prisma.employeeAssignment.updateMany({ where: { employeeId: s.storesA.employeeId }, data: { isCurrent: false, endDate: new Date("2026-06-01") } });
    await prisma.userRole.updateMany({ where: { userId: s.ict.userId }, data: { effectiveUntil: new Date("2026-06-01") } });
    expect(await s.seen(s.storesA)).toEqual([]);
    expect(await s.seen(s.ict)).toEqual([]);
  });

  it("lets an owner finish their task once, under their own name", async () => {
    const s = await setup();
    const t = await s.task("stores", { ownerKind: "DEPARTMENT", ownerId: s.stores.id });
    const finish = (who: typeof s.hr) => owners.finishOwnTask("onboarding", who, { taskId: t.id, note: "Shown round" });
    expect((await finish(s.accountant)).ok).toBe(false);
    expect((await finish(s.joiner)).ok).toBe(false);
    expect((await finish({ ...s.storesA, organizationId: "other" })).ok).toBe(false);
    const both = await Promise.all([finish(s.storesA), finish(s.storesB)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await s.read(t.id)).toMatchObject({ status: "COMPLETED", notes: "Shown round" });
  });

  it("does not let an owner finish a built-in step, a tied one, or one out of order", async () => {
    const s = await setup();
    const mine = { ownerKind: "DEPARTMENT", ownerId: s.stores.id };
    const built = await s.task("built", { ...mine, code: "ACTIVATE_CONTRACT" });
    const tied = await s.task("tied", { ...mine, requirementKeys: ["payroll:salary"] });
    const later = await s.task("later", { ...mine, dependsOn: ["built"] });
    for (const t of [built, tied, later]) {
      const result = await owners.finishOwnTask("onboarding", s.storesA, { taskId: t.id, note: "" });
      expect(result.ok).toBe(false);
      expect(result.message).not.toMatch(/salary|built/i);
      expect((await s.read(t.id)).status).toBe("PENDING");
    }
  });

  it("hands a task that needs a check to HR", async () => {
    const s = await setup();
    const t = await s.task("form", { ownerKind: "EMPLOYEE", needsCheck: true });
    expect((await owners.finishOwnTask("onboarding", s.joiner, { taskId: t.id, note: "" })).ok).toBe(true);
    expect(await s.read(t.id)).toMatchObject({ status: "IN_PROGRESS", submittedByUserId: s.joiner.userId });
  });

  it("tells the officer on the case when an owner can't do it", async () => {
    const s = await setup();
    const t = await s.task("stores", { ownerKind: "DEPARTMENT", ownerId: s.stores.id });
    expect((await owners.reportOwnTask("onboarding", s.storesA, { taskId: t.id, reason: "no" })).ok).toBe(false);
    expect((await owners.reportOwnTask("onboarding", s.storesA, { taskId: t.id, reason: "No uniforms left" })).ok).toBe(true);
    expect(await s.read(t.id)).toMatchObject({ status: "BLOCKED", notes: "No uniforms left" });
    const told = await prisma.notification.findMany({ where: { relatedId: t.id }, include: { recipients: true } });
    expect(told.flatMap((n) => n.recipients.map((r) => r.userId))).toEqual([s.hr.userId]);
  });

  it("reminds the owners, or HR's officer when nobody can sign in", async () => {
    const s = await setup();
    const shared = await s.task("stores", { ownerKind: "DEPARTMENT", ownerId: s.stores.id });
    const empty = await prisma.department.create({ data: { organizationId: s.org.id, name: "Empty" } });
    const nobody = await s.task("empty", { ownerKind: "DEPARTMENT", ownerId: empty.id });
    const waiting = await s.task("waiting", { ownerKind: "EMPLOYEE", dependsOn: ["stores"] });
    await remind();
    await remind();
    const told = async (id: string) =>
      (await prisma.notification.findMany({ where: { relatedId: id }, include: { recipients: true } })).flatMap((n) => n.recipients.map((r) => r.userId)).sort();
    expect(await told(shared.id)).toEqual([s.storesA.userId, s.storesB.userId].sort());
    expect(await told(nobody.id)).toEqual([s.hr.userId]);
    expect(await told(waiting.id)).toEqual([]);
  });

  it("counts only what can be done today for the summary email", async () => {
    const s = await setup();
    const mine = { ownerKind: "DEPARTMENT", ownerId: s.stores.id };
    await s.task("now", mine);
    await s.task("later", { ...mine, dependsOn: ["now"] });
    expect(await owners.countOwnLifecycleTasks(s.storesA)).toBe(1);
    expect(await owners.countOwnLifecycleTasks(s.accountant)).toBe(0);
  });
});
