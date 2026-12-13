/**
 * Every way of adding a person ends at one record.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sendLink = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("server-only", () => ({}));
vi.mock("@/src/modules/auth/services/auth-tokens", async (original) => ({ ...(await original<object>()), sendAccountLinkEmail: sendLink }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Adding a person (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let register: typeof import("./register-person").registerPerson;
  let returning: typeof import("./returning-people");
  let imports: typeof import("./people-import");
  let duplicates: typeof import("@/src/modules/admin/data/find-person-duplicates");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    register = (await import("./register-person")).registerPerson;
    returning = await import("./returning-people");
    imports = await import("./people-import");
    duplicates = await import("@/src/modules/admin/data/find-person-duplicates");
  });
  beforeEach(() => sendLink.mockClear());

  const audit = { ipAddress: null, userAgent: null, clientHostName: null };
  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Adding ${code}` } });
    const stores = await prisma.department.create({ data: { organizationId: org.id, name: "Stores" } });
    await prisma.role.create({ data: { organizationId: org.id, code: "EMPLOYEE", name: "Employee" } });
    await prisma.numberingSequence.create({ data: { organizationId: org.id, sequenceCode: "EMPLOYEE", name: "Employees", prefix: "E-", minimumLength: 4, currentNumber: 0 } });
    const user = (n: string) => prisma.user.create({ data: { organizationId: org.id, email: `${n}-${code}@example.test`, firstName: n, lastName: "Reid", isActive: true, status: "ACTIVE" } });
    const [entered, approver] = await Promise.all([user("hana"), user("omar")]);
    const actor = { organizationId: org.id, userId: approver.id, enteredByUserId: entered.id, audit };
    const person = (over: Record<string, string | string[]> = {}) => ({ firstName: "Ana", lastName: "Reid", workforceCategory: "EMPLOYEE", employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: "2019-03-01", ...over });
    const add = async (over: Record<string, string | string[]>) => {
      const result = await register(actor, person(over));
      if (!result.ok) throw new Error(result.message);
      return read(result.employeeId);
    };
    const read = (id: string) =>
      prisma.employee.findUniqueOrThrow({ where: { id }, include: { registration: true, previousPeriods: true, user: { include: { roles: true } }, assignments: { orderBy: { startDate: "asc" } }, onboardingCases: { include: { tasks: true } } } });
    return { org, stores, code, entered, approver, actor, person, add, read };
  }

  it("starts onboarding for a new person, and sends the invitation only when asked", async () => {
    const s = await setup();
    const ana = await s.add({ registrationMethod: "NEW", sendInvite: "on", personalEmail: `ana-${s.code}@example.test`, departmentId: s.stores.id });
    expect(ana).toMatchObject({ employeeNumber: "E-0001", registration: { method: "NEW", enteredByUserId: s.entered.id, approvedByUserId: s.approver.id, standing: null } });
    expect(ana.onboardingCases).toHaveLength(1);
    expect(ana.onboardingCases[0]!.tasks.length).toBeGreaterThan(0);
    expect(sendLink).toHaveBeenCalledTimes(1);
    const ben = await s.add({ registrationMethod: "NEW", onboardingTemplateId: "NONE", firstName: "Ben", personalEmail: `ben-${s.code}@example.test` });
    expect(ben.onboardingCases).toHaveLength(0);
    expect(ben.user?.status).toBe("INVITED");
    expect(sendLink).toHaveBeenCalledTimes(1);
  });

  it("treats an entry made before the choice existed as it was then", async () => {
    const s = await setup();
    const ana = await s.add({ personalEmail: `ana-${s.code}@example.test` });
    expect(ana.registration).toBeNull();
    expect(ana.onboardingCases).toHaveLength(0);
    expect(sendLink).toHaveBeenCalledTimes(1);
  });

  it("registers someone who already works here with their own number and dates, and starts nothing", async () => {
    const s = await setup();
    const ana = await s.add({ registrationMethod: "EXISTING", existingNumber: "E-0002", departmentId: s.stores.id, jobStartDate: "2021-06-01", standing: "PREVIOUSLY_ONBOARDED", standingNote: "Before EdgeConnect", personalEmail: `ana-${s.code}@example.test` });
    expect(ana).toMatchObject({ employeeNumber: "E-0002", registration: { standing: "PREVIOUSLY_ONBOARDED", standingByUserId: s.entered.id } });
    expect(ana.assignments[0]!.startDate.toISOString().slice(0, 10)).toBe("2021-06-01");
    expect(ana.onboardingCases).toHaveLength(0);
    expect(sendLink).not.toHaveBeenCalled();
    expect(await register(s.actor, s.person({ registrationMethod: "EXISTING", firstName: "Ben", existingNumber: "e-0002" }))).toMatchObject({ ok: false });
    // The sequence steps over the number already in use.
    expect((await s.add({ registrationMethod: "EXISTING", firstName: "Cy" })).employeeNumber).toBe("E-0001");
    expect((await s.add({ registrationMethod: "EXISTING", firstName: "Di" })).employeeNumber).toBe("E-0003");
  });

  it("asks only for what is missing", async () => {
    const s = await setup();
    const ana = await s.add({ registrationMethod: "PARTIAL", requirementKeys: ["documents:required", "placement:position"] });
    expect(ana.onboardingCases).toHaveLength(1);
    expect(ana.onboardingCases[0]).toMatchObject({ caseType: "CONTINUING", templateId: null });
    expect(ana.onboardingCases[0]!.tasks.flatMap((t) => t.requirementKeys).sort()).toEqual(["documents:required", "placement:position"]);
  });

  async function leaver(s: Awaited<ReturnType<typeof setup>>, over = {}) {
    const ana = await s.add({ registrationMethod: "EXISTING", departmentId: s.stores.id, jobStartDate: "2019-03-01", personalEmail: `ana-${s.code}@example.test`, nisNumber: "NIS-778812", phone: "555-0101" });
    await prisma.user.update({ where: { id: ana.user!.id }, data: { isActive: false, status: "DISABLED" } });
    await prisma.employee.update({ where: { id: ana.id }, data: { employmentStatus: "TERMINATED", terminationDate: new Date("2024-05-31"), fileFrozenAt: new Date(), isArchived: true, ...over } });
    return ana;
  }

  it("brings someone back on the same record, keeping their earlier time here", async () => {
    const s = await setup();
    const before = await leaver(s);
    const count = await prisma.employee.count({ where: { organizationId: s.org.id } });
    const entry = s.person({ registrationMethod: "RETURNING", returningEmployeeId: before.id, hireDate: "2027-01-04", personalEmail: `ana-${s.code}@example.test`, nisNumber: "NIS-778812", phone: "555-0199", address: "", departmentId: s.stores.id });
    const prepared = await returning.prepareReturn(s.org.id, entry);
    if (!prepared.ok) throw new Error(prepared.message);
    // Only what was changed travels with the entry.
    expect(prepared.payload).not.toHaveProperty("nisNumber");
    expect(prepared.payload.phone).toBe("555-0199");
    // Corrected on the record while the entry waited: that stays.
    await prisma.employee.update({ where: { id: before.id }, data: { nisNumber: "NIS-778813" } });

    const result = await register(s.actor, prepared.payload);
    expect(result).toMatchObject({ ok: true, employeeId: before.id });
    const after = await s.read(before.id);
    expect(await prisma.employee.count({ where: { organizationId: s.org.id } })).toBe(count);
    expect(after).toMatchObject({ employeeNumber: before.employeeNumber, employmentStatus: "ACTIVE", terminationDate: null, isArchived: false, fileFrozenAt: null, nisNumber: "NIS-778813", phone: "555-0199" });
    expect(after.previousPeriods).toHaveLength(1);
    expect(after.previousPeriods[0]).toMatchObject({ startDate: new Date("2019-03-01"), endDate: new Date("2024-05-31"), leftAs: "TERMINATED", departmentName: "Stores" });
    expect(after.assignments.map((a) => [a.isCurrent, a.endDate?.toISOString().slice(0, 10) ?? null])).toEqual([[false, "2024-05-31"], [true, null]]);
    expect(after.onboardingCases[0]).toMatchObject({ caseType: "REHIRE" });
    // Opening the old sign-in again is for Access.
    expect(after.user).toMatchObject({ isActive: false, status: "DISABLED" });
    expect(sendLink).not.toHaveBeenCalled();
    // A second approval finds them already back.
    expect(await register(s.actor, prepared.payload)).toMatchObject({ ok: false, message: "This person still works here." });
  });

  it("won't bring someone back over an open exit or contract, or before they left", async () => {
    const s = await setup();
    const ana = await leaver(s);
    const entry = (over = {}) => s.person({ registrationMethod: "RETURNING", returningEmployeeId: ana.id, hireDate: "2027-01-04", ...over });
    expect(await register(s.actor, entry({ hireDate: "2024-05-31" }))).toMatchObject({ ok: false });
    expect(await returning.prepareReturn("another-organisation", entry())).toMatchObject({ ok: false });
    const contract = await prisma.employmentContract.create({ data: { employeeId: ana.id, contractType: "PERMANENT", status: "ACTIVE", isCurrent: true, startDate: new Date("2019-03-01"), jobTitle: "Clerk", baseSalary: 1 } });
    expect(await register(s.actor, entry())).toMatchObject({ ok: false, message: "Their last contract is still active. Close it first." });
    await prisma.employmentContract.update({ where: { id: contract.id }, data: { isCurrent: false, status: "TERMINATED" } });
    const exit = await prisma.employeeOffboardingCase.create({ data: { organizationId: s.org.id, employeeId: ana.id } });
    expect(await register(s.actor, entry())).toMatchObject({ ok: false, message: "Their exit is still open. Finish or cancel it first." });
    await prisma.employeeOffboardingCase.update({ where: { id: exit.id }, data: { status: "COMPLETED" } });
    expect(await prisma.employeePreviousPeriod.count({ where: { employeeId: ana.id } })).toBe(0);
  });

  it("asks for a last day that is not on file instead of making one up", async () => {
    const s = await setup();
    const ana = await leaver(s, { terminationDate: null });
    const entry = s.person({ registrationMethod: "RETURNING", returningEmployeeId: ana.id, hireDate: "2027-01-04" });
    expect(await returning.prepareReturn(s.org.id, entry)).toMatchObject({ ok: false, fieldErrors: { lastDay: expect.any(String) } });
    expect(await returning.prepareReturn(s.org.id, { ...entry, lastDay: "2024-01-31" })).toMatchObject({ ok: true });
  });

  it("spots someone who worked here before when they are entered as new", async () => {
    const s = await setup();
    const ana = await leaver(s);
    const entry = s.person({ registrationMethod: "NEW", nisNumber: "nis 778812", firstName: "Anna" });
    expect((await duplicates.findLeaverOnFile(s.org.id, entry))?.id).toBe(ana.id);
    expect(await duplicates.findPersonOnFile(s.org.id, entry)).toBeNull();
    expect(await duplicates.findLeaverOnFile(s.org.id, { ...entry, registrationMethod: "RETURNING" })).toBeNull();
  });

  const HEAD = "First name,Last name,Employee number,Employment type,Hire date,Department,In this job since,Personal email,NIS number";
  it("imports the lines that are right, once, and says what is wrong with the rest", async () => {
    const s = await setup();
    await leaver(s);
    await s.add({ registrationMethod: "EXISTING", firstName: "Here", existingNumber: "H-1", nisNumber: "NIS-100200" });
    const csv = [HEAD,
      `Ben,Cole,B-1,Permanent,01/02/2015,stores,01/02/2016,ben-${s.code}@example.test,NIS-300400`,
      "Cy,Dean,,Contract,2020-01-06,,,,",
      "Here,Reid,,Permanent,2019-03-01,,,,NIS-100200",
      "Ana,Reid,,Permanent,2019-03-01,,,,NIS-778812",
      "Ben,Cole,,Permanent,01/02/2015,,,,NIS-300400",
      "Eve,Fox,H-1,Permanent,01/02/2015,,,,",
      "Flo,Gray,,Permanent,01/02/2015,Nowhere,01/02/2015,,",
      "Gus,Hill,,Permanent,01/02/2015,Stores,,,",
    ].join("\n");
    const options = { standing: "BYPASSED", requirementKeys: [] };
    const checked = await imports.checkPeopleImport(s.org.id, csv, null, options);
    expect(checked.ready).toBe(2);
    expect(checked.rows.map((r) => r.problems.length)).toEqual([0, 0, 1, 1, 1, 1, 1, 1]);
    expect(checked.rows.slice(2).map((r) => r.problems[0])).toEqual([
      expect.stringContaining("Already on file"), expect.stringContaining("Worked here before"), "The same person as line 2.",
      "Employee number H-1 is already in use.", 'There is no department called "Nowhere".', "Say since when they have been in this job.",
    ]);

    const send = () => imports.submitPeopleImport({ organizationId: s.org.id, userId: s.entered.id, csv, mapping: null, options, fileName: "staff.xlsx", expected: 2, audit });
    const both = await Promise.all([send(), send()]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const drafts = await prisma.recordDraft.findMany({ where: { organizationId: s.org.id }, orderBy: { createdAt: "asc" } });
    expect(drafts.map((d) => [d.title, d.status, d.batchName])).toEqual([["Ben Cole", "SUBMITTED", "staff.xlsx"], ["Cy Dean", "SUBMITTED", "staff.xlsx"]]);

    const ben = await register(s.actor, { ...(drafts[0]!.payload as Record<string, string>), sendInvite: "on" });
    if (!ben.ok) throw new Error(ben.message);
    expect(await s.read(ben.employeeId)).toMatchObject({ employeeNumber: "B-1", registration: { method: "BULK", standing: "BYPASSED" }, onboardingCases: [] });
    // Not even if the entry says so.
    expect(sendLink).not.toHaveBeenCalled();
  });
});
