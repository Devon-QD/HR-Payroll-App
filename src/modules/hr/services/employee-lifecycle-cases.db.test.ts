/**
 * Offboarding database tests: closed cases stay closed, and switching off an
 * account follows the same protections as the Access page.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Lifecycle cases (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let service: typeof import("./employee-lifecycle-cases");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    service = await import("./employee-lifecycle-cases");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Lifecycle ${code}` } });
    const hr = await prisma.user.create({
      data: { organizationId: org.id, email: `hr-${code}@example.test`, firstName: "Hana", lastName: "Reid" },
    });
    const employee = await prisma.employee.create({
      data: { organizationId: org.id, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Tester", employmentType: "PERMANENT", hireDate: new Date("2026-06-15") },
    });
    const login = await prisma.user.create({
      data: { organizationId: org.id, employeeId: employee.id, email: `ana-${code}@example.test`, firstName: "Ana", lastName: "Tester", isActive: true, status: "ACTIVE" },
    });
    await prisma.userSession.create({
      data: { userId: login.id, expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const opened = await service.openEmployeeOffboardingCase({ organizationId: org.id, employeeId: employee.id, openedByUserId: hr.id });
    const tasks = await prisma.employeeOffboardingTask.findMany({ where: { caseId: opened.id } });
    const taskId = (c: string) => tasks.find((t) => t.code === c)!.id;
    const account = () => prisma.user.findUniqueOrThrow({ where: { id: login.id }, include: { sessions: true } });
    return { org, hr, employee, caseId: opened.id, taskId, account };
  }

  it("switches off the account, ends its sessions and records who did it", async () => {
    const s = await setup();
    await service.completeOffboardingTask({ taskId: s.taskId("REVOKE_ACCESS"), completedByUserId: s.hr.id, checkAccountChange: async () => null });
    const user = await s.account();
    expect(user.isActive).toBe(false);
    expect(user.sessions.every((x) => x.revokedAt)).toBe(true);
    expect(await prisma.auditEvent.count({ where: { entityId: s.taskId("REVOKE_ACCESS"), action: "COMPLETE", userId: s.hr.id } })).toBe(1);
  });

  it.each([
    ["refused", async () => "Protected."],
    ["not checked", undefined],
  ])("changes nothing when the account change is %s", async (_name, checkAccountChange) => {
    const s = await setup();
    const id = s.taskId("REVOKE_ACCESS");
    await expect(
      service.completeOffboardingTask({ taskId: id, completedByUserId: s.hr.id, checkAccountChange }),
    ).rejects.toBeInstanceOf(service.AccessRevocationDenied);
    expect((await s.account()).isActive).toBe(true);
    expect((await prisma.employeeOffboardingTask.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
  });

  it("does nothing on a cancelled case", async () => {
    const s = await setup();
    await service.cancelEmployeeOffboardingCase({ caseId: s.caseId, organizationId: s.org.id, cancelledByUserId: s.hr.id });
    expect(
      await service.completeOffboardingTask({ taskId: s.taskId("REVOKE_ACCESS"), completedByUserId: s.hr.id, checkAccountChange: async () => null }),
    ).toBeNull();
    expect((await s.account()).isActive).toBe(true);
    expect((await prisma.employeeOffboardingCase.findUniqueOrThrow({ where: { id: s.caseId } })).status).toBe("CANCELLED");
  });

  it("completes once when two people press at the same time, and closes the case at the end", async () => {
    const s = await setup();
    const finish = (code: string) =>
      service.completeOffboardingTask({ taskId: s.taskId(code), completedByUserId: s.hr.id, checkAccountChange: async () => null });
    const both = await Promise.all([finish("CLOSE_CONTRACT"), finish("CLOSE_CONTRACT")]);
    expect(both.filter(Boolean)).toHaveLength(1);
    await Promise.all(["FREEZE_EMPLOYEE_FILE", "RETURN_ASSETS", "FINAL_PAY_CHECK", "REVOKE_ACCESS"].map(finish));
    expect((await prisma.employeeOffboardingCase.findUniqueOrThrow({ where: { id: s.caseId } })).status).toBe("COMPLETED");
  });

  it("does not let another organisation cancel or change a case", async () => {
    const s = await setup();
    await expect(
      service.cancelEmployeeOffboardingCase({ caseId: s.caseId, organizationId: "other", cancelledByUserId: s.hr.id }),
    ).rejects.toThrow("OFFBOARDING_CASE_NOT_FOUND");
    await expect(
      service.setLifecycleTaskDueAt({ kind: "offboarding", taskId: s.taskId("RETURN_ASSETS"), employeeId: s.employee.id, organizationId: "other", dueAt: null }),
    ).rejects.toThrow("LIFECYCLE_TASK_NOT_FOUND");
  });
});
