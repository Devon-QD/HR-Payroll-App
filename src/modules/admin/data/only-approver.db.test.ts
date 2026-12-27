/**
 * Who may approve their own new person: only someone who has always been alone.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("The only person who can approve new people (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let isOnly: typeof import("./only-approver").isOnlyPeopleApprover;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    isOnly = (await import("./only-approver")).isOnlyPeopleApprover;
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Alone ${code}` } });
    const permission = await prisma.permission.upsert({
      where: { code: "people.manage" },
      update: {},
      create: { code: "people.manage", name: "Manage people", moduleKey: "hr" },
    });
    const hr = await prisma.role.create({ data: { organizationId: org.id, code: "HR", name: "HR", permissions: { create: { permissionId: permission.id } } } });
    const staff = await prisma.role.create({ data: { organizationId: org.id, code: "EMPLOYEE", name: "Employee" } });
    const user = (name: string, roleId: string) =>
      prisma.user.create({ data: { organizationId: org.id, email: `${name}-${code}@example.test`, firstName: name, lastName: "Reid", isActive: true, status: "ACTIVE", roles: { create: { roleId } } } });
    return { org, hr, staff, user, admin: await user("ana", hr.id) };
  }

  it("holds while the others on file have no HR access", async () => {
    const s = await setup();
    expect(await isOnly(s.org.id, s.admin.id)).toBe(true);
    await s.user("ben", s.staff.id);
    expect(await isOnly(s.org.id, s.admin.id)).toBe(true);
  });

  it("ends when someone else gets HR access, and switching them off does not bring it back", async () => {
    const s = await setup();
    const omar = await s.user("omar", s.hr.id);
    expect(await isOnly(s.org.id, s.admin.id)).toBe(false);
    await prisma.user.update({ where: { id: omar.id }, data: { isActive: false } });
    expect(await isOnly(s.org.id, s.admin.id)).toBe(false);
  });

  it("stays ended once someone else has approved a person here", async () => {
    const s = await setup();
    const ben = await s.user("ben", s.staff.id);
    await prisma.recordDraft.create({ data: { organizationId: s.org.id, kind: "EMPLOYEE", title: "Cara", payload: {}, createdByUserId: s.admin.id, status: "APPROVED", reviewedByUserId: ben.id, decidedAt: new Date() } });
    expect(await isOnly(s.org.id, s.admin.id)).toBe(false);
  });
});
