/**
 * Task engine database tests: deferral, waivers, checks, dates, templates and
 * tasks that settle from what the modules report.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import type { TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";

const url = process.env.HR_TEST_DATABASE_URL;
const TODAY = "2026-12-13";
const own = (taskKey: string, over: Partial<TemplateTaskInput> = {}): TemplateTaskInput => ({
  taskKey, code: null, label: `Task ${taskKey}`, instructions: null, mandatory: true, neededBy: "COMPLETION", ownerKind: null, ownerId: null,
  requirementKeys: [], dependsOn: [], needsCheck: false, waivable: true, dueAnchor: null, dueOffsetDays: null, ...over,
});

describe.skipIf(!url)("Lifecycle tasks (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let cases: typeof import("./employee-lifecycle-cases");
  let engine: typeof import("./lifecycle-tasks");
  let admin: typeof import("./lifecycle-template-admin");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    cases = await import("./employee-lifecycle-cases");
    engine = await import("./lifecycle-tasks");
    admin = await import("./lifecycle-template-admin");
  });

  async function setup(tasks: TemplateTaskInput[], kind: "onboarding" | "offboarding" = "onboarding") {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Engine ${code}` } });
    const user = (n: string, employeeId?: string) =>
      prisma.user.create({ data: { organizationId: org.id, employeeId, email: `${n}-${code}@example.test`, firstName: n, lastName: "Reid", isActive: true, status: "ACTIVE" } });
    const employee = await prisma.employee.create({
      data: { organizationId: org.id, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Tester", employmentType: "PERMANENT", hireDate: new Date("2027-01-04") },
    });
    const [hr, other, self] = await Promise.all([user("hana"), user("omar"), user("ana", employee.id)]);
    const as = (u: { id: string; employeeId: string | null }) => ({ userId: u.id, employeeId: u.employeeId, organizationId: org.id });
    const save = (over: object = {}) =>
      admin.publishTemplate(as(hr), { id: null, kind, name: "Own template", match: null, isDefault: false, expectedVersion: 0, tasks, ...over });
    const saved = await save();
    if (!saved.ok) throw new Error(saved.message);
    const open = () =>
      kind === "onboarding"
        ? cases.openEmployeeOnboardingCase({ organizationId: org.id, employeeId: employee.id, openedByUserId: hr.id, templateId: saved.id, proposedStartDate: new Date("2027-01-04") })
        : cases.openEmployeeOffboardingCase({ organizationId: org.id, employeeId: employee.id, openedByUserId: hr.id, templateId: saved.id });
    const { id: caseId } = await open();
    const table = (kind === "onboarding" ? prisma.employeeOnboardingTask : prisma.employeeOffboardingTask) as unknown as typeof prisma.employeeOnboardingTask;
    const task = (taskKey: string) => table.findFirstOrThrow({ where: { caseId, taskKey } });
    const status = async () =>
      (kind === "onboarding" ? await prisma.employeeOnboardingCase.findUniqueOrThrow({ where: { id: caseId } }) : await prisma.employeeOffboardingCase.findUniqueOrThrow({ where: { id: caseId } })).status;
    const finish = async (key: string, u = hr) => {
      const id = (await task(key)).id;
      const next = await engine.beforeManualCompletion(kind, as(u), id, null);
      if (next.next === "STOP") return next.result;
      await (kind === "onboarding" ? cases.completeOnboardingTask : cases.completeOffboardingTask)({ taskId: id, completedByUserId: u.id });
      return { ok: true, message: "" };
    };
    return { org, employee, hr, other, self, as, saved, save, caseId, task, status, finish };
  }

  it("copies the template, so a later version changes only new cases", async () => {
    const s = await setup([own("a", { dueAnchor: "START", dueOffsetDays: -3 }), own("b", { dependsOn: ["a"] })]);
    const row = await prisma.employeeOnboardingCase.findUniqueOrThrow({ where: { id: s.caseId }, include: { tasks: true } });
    expect(row).toMatchObject({ templateId: s.saved.id, templateVersion: 1 });
    expect((await s.task("a")).dueAt?.toISOString()).toBe("2027-01-01T23:59:59.000Z");

    const next = await s.save({ id: s.saved.id, expectedVersion: 1, tasks: [own("c")] });
    expect(next.ok).toBe(true);
    expect(await prisma.employeeOnboardingTask.count({ where: { caseId: s.caseId } })).toBe(2);
    const versions = await admin.listTemplateVersions(s.org.id, s.saved.id);
    expect(versions.map((v) => [v.version, v.taskLabels])).toEqual([[2, ["Task c"]], [1, ["Task a", "Task b"]]]);
    // Published from an old screen: refused, nothing lost.
    expect((await s.save({ id: s.saved.id, expectedVersion: 1 })).ok).toBe(false);
    expect((await admin.getTemplate("other", s.saved.id))).toBeNull();
  });

  it("keeps the version an untouched standard template had before it was first changed", async () => {
    const s = await setup([own("a")]);
    const standard = (await admin.listTemplates(s.org.id)).find((t) => t.kind === "onboarding" && t.isDefault)!;
    const before = standard.tasks.map((t) => t.label);
    const saved = await admin.publishTemplate(s.as(s.hr), { ...standard, expectedVersion: 1, tasks: standard.tasks.slice(1) });
    expect(saved).toMatchObject({ ok: true });
    expect((await admin.listTemplateVersions(s.org.id, standard.id)).at(-1)).toMatchObject({ version: 1, taskLabels: before, byUserId: null });
    expect((await admin.retireTemplate(s.as(s.hr), standard.id)).ok).toBe(false);
  });

  it("refuses an owner from another organisation", async () => {
    const s = await setup([own("a")]);
    const elsewhere = await setup([own("a")]);
    const role = await prisma.role.create({ data: { organizationId: elsewhere.org.id, code: "R", name: "Theirs" } });
    expect((await s.save({ tasks: [own("a", { ownerKind: "ROLE", ownerId: role.id })] })).ok).toBe(false);
  });

  it("keeps tasks in order", async () => {
    const s = await setup([own("a"), own("b", { dependsOn: ["a"] })]);
    expect(await s.finish("b")).toMatchObject({ ok: false, message: "Do this first: Task a." });
    await s.finish("a");
    expect(await s.finish("b")).toMatchObject({ ok: true });
    expect(await s.status()).toBe("COMPLETED");
  });

  it("puts a task off with a reason: they may start, but the case stays open", async () => {
    const s = await setup([own("a", { neededBy: "MILESTONE" })]);
    const taskId = (await s.task("a")).id;
    const put = (until: string, reason: string) => engine.deferTask("onboarding", s.as(s.hr), { taskId, until, reason, today: TODAY });
    expect((await put(TODAY, "Waiting on the bank")).ok).toBe(false);
    expect((await put("2027-02-30", "Waiting on the bank")).ok).toBe(false);
    expect((await put("2027-02-01", "")).ok).toBe(false);
    expect((await put("2027-02-01", "Waiting on the bank")).ok).toBe(true);
    expect(await s.status()).toBe("READY");
    expect(await s.task("a")).toMatchObject({ status: "PENDING", deferredByUserId: s.hr.id, deferredReason: "Waiting on the bank" });
    await engine.resumeTask("onboarding", s.as(s.hr), taskId);
    expect(await s.status()).toBe("OPEN");
  });

  it("waives with a reason and a name, never in your own case, and can be undone", async () => {
    const s = await setup([own("a"), own("b", { waivable: false })]);
    const waive = async (key: string, u: typeof s.hr, reason = "Not needed here") => engine.waiveTask("onboarding", s.as(u), { taskId: (await s.task(key)).id, reason });
    expect((await waive("a", s.self)).ok).toBe(false);
    expect((await waive("b", s.hr)).ok).toBe(false);
    expect((await waive("a", s.hr, "no")).ok).toBe(false);
    expect((await waive("a", s.hr)).ok).toBe(true);
    const row = await s.task("a");
    expect(row).toMatchObject({ status: "SKIPPED", waivedByUserId: s.hr.id, waivedReason: "Not needed here" });
    expect(await prisma.auditEvent.count({ where: { entityId: row.id, action: "WAIVE", userId: s.hr.id } })).toBe(1);
    await engine.reopenTask("onboarding", s.as(s.hr), { taskId: row.id, reason: "Needed after all" });
    expect(await s.task("a")).toMatchObject({ status: "PENDING", waivedAt: null, waivedReason: null });
  });

  it("needs a second person when the task asks for a check", async () => {
    const s = await setup([own("a", { needsCheck: true })]);
    await s.finish("a");
    const taskId = (await s.task("a")).id;
    expect(await s.status()).toBe("OPEN");
    const check = (u: typeof s.hr, accept: boolean, note = "") => engine.checkTask("onboarding", s.as(u), { taskId, accept, note });
    expect((await check(s.hr, true)).ok).toBe(false);
    expect((await check(s.self, true)).ok).toBe(false);
    expect((await check(s.other, false, "The form is not signed")).ok).toBe(true);
    expect(await s.task("a")).toMatchObject({ status: "PENDING", submittedAt: null });
    await s.finish("a");
    expect((await check(s.other, true)).ok).toBe(true);
    expect(await s.task("a")).toMatchObject({ status: "COMPLETED", submittedByUserId: s.hr.id, completedByUserId: s.other.id });
    expect(await s.status()).toBe("COMPLETED");
  });

  it("moves only open due dates when the start date changes", async () => {
    const at = { dueAnchor: "START", dueOffsetDays: 2 } as const;
    const s = await setup([own("a", at), own("b", at), own("c")]);
    await s.finish("a");
    const fixed = (await s.task("c")).dueAt;
    await engine.changeCaseDate("onboarding", s.as(s.hr), { caseId: s.caseId, date: "2027-02-01" });
    expect((await s.task("a")).dueAt?.toISOString().slice(0, 10)).toBe("2027-01-06");
    expect((await s.task("b")).dueAt?.toISOString().slice(0, 10)).toBe("2027-02-03");
    expect((await s.task("c")).dueAt).toEqual(fixed);
  });

  it("settles a task from the module that owns it, and asks again if that changes", async () => {
    const s = await setup([own("a", { requirementKeys: ["access:login"] }), own("b")]);
    const login = (isActive: boolean) => prisma.user.update({ where: { id: s.self.id }, data: { isActive } });
    await login(false);
    expect(await engine.reconcileCase("onboarding", s.caseId)).toEqual({ settled: 0, reopened: 0 });
    expect((await s.finish("a")).ok).toBe(false);
    await login(true);
    expect(await engine.reconcileCase("onboarding", s.caseId)).toEqual({ settled: 1, reopened: 0 });
    expect(await s.task("a")).toMatchObject({ status: "COMPLETED", settledBySystem: true, completedByUserId: null });
    expect(await engine.reconcileCase("onboarding", s.caseId)).toEqual({ settled: 0, reopened: 0 });
    await login(false);
    expect(await engine.reconcileCase("onboarding", s.caseId)).toEqual({ settled: 0, reopened: 1 });
    expect((await s.task("a")).status).toBe("PENDING");
  });

  it("neither settles nor reopens when a module cannot answer", async () => {
    const s = await setup([own("a", { requirementKeys: ["access:login"] })]);
    const failed = { key: "access:unavailable", area: "ACCESS" as const, label: "Access", state: "UNKNOWN" as const, reason: "Down", gates: [], waitingOn: null, href: null };
    expect(await engine.reconcileCase("onboarding", s.caseId, { leaving: false, facts: [failed] })).toEqual({ settled: 0, reopened: 0 });
    expect((await s.task("a")).status).toBe("PENDING");
  });

  it("takes a leaver's clearance away when a login is opened again", async () => {
    const s = await setup([own("a", { requirementKeys: ["access:closed"], neededBy: "MILESTONE" }), own("b")], "offboarding");
    await prisma.user.update({ where: { id: s.self.id }, data: { isActive: false } });
    await engine.reconcileCase("offboarding", s.caseId);
    expect(await s.status()).toBe("CLEARED");
    await prisma.user.update({ where: { id: s.self.id }, data: { isActive: true } });
    await engine.reconcileCase("offboarding", s.caseId);
    expect(await s.status()).toBe("OPEN");
  });

  it("leaves a closed case, and tasks from before the engine, alone", async () => {
    const s = await setup([own("a")]);
    await prisma.employeeOnboardingTask.updateMany({ where: { caseId: s.caseId }, data: { taskKey: null, code: "ACTIVATE_CONTRACT", requirementKeys: [] } });
    expect(await engine.reconcileCase("onboarding", s.caseId)).toEqual({ settled: 0, reopened: 0 });
    await cases.cancelEmployeeOnboardingCase({ caseId: s.caseId, organizationId: s.org.id, cancelledByUserId: s.hr.id });
    const task = await prisma.employeeOnboardingTask.findFirstOrThrow({ where: { caseId: s.caseId } });
    expect((await engine.reopenTask("onboarding", s.as(s.hr), { taskId: task.id, reason: "Needed after all" })).ok).toBe(false);
    expect((await engine.addTask("onboarding", s.as(s.hr), { caseId: s.caseId, task: own("x") })).ok).toBe(false);
    expect(await s.status()).toBe("CANCELLED");
  });

  it("does not let another organisation touch a task", async () => {
    const s = await setup([own("a")]);
    const stranger = { userId: s.hr.id, employeeId: null, organizationId: "other" };
    expect((await engine.waiveTask("onboarding", stranger, { taskId: (await s.task("a")).id, reason: "Not needed here" })).ok).toBe(false);
    expect((await engine.addTask("onboarding", stranger, { caseId: s.caseId, task: own("x") })).ok).toBe(false);
  });

  it("adds a task to one case only", async () => {
    const s = await setup([own("a")]);
    expect((await engine.addTask("onboarding", s.as(s.hr), { caseId: s.caseId, task: own("x", { label: "Show them the stores" }) })).ok).toBe(true);
    expect(await prisma.employeeOnboardingTask.count({ where: { caseId: s.caseId, label: "Show them the stores" } })).toBe(1);
    expect((await admin.getTemplate(s.org.id, s.saved.id))!.tasks).toHaveLength(1);
  });
});
