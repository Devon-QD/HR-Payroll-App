import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ organizationId: "", userId: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => session.organizationId, requireSessionOrganizationId: async () => session.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", async (original) => ({ ...(await original<object>()), requireActor: async () => ({ ok: true, actor: { userId: session.userId, can: () => true, canAny: () => true } }) }));

const url = process.env.HR_TEST_DATABASE_URL;

/** One organisation, one person and their contract, created after the migrations as on every new install. */
async function makeOrganisation(prisma: typeof import("@/lib/prisma").prisma) {
  const code = randomUUID().slice(0, 8);
  const start = new Date("2026-01-01");
  const { id: organizationId } = await prisma.organization.create({ data: { code, name: `Defaults ${code}` } });
  const { id: departmentId } = await prisma.department.create({ data: { organizationId, code: `D-${code}`, name: "Accounts" } });
  const { id: positionId } = await prisma.position.create({ data: { departmentId, title: "Accounts Officer", code: "AO-001" } });
  const { id: employeeId } = await prisma.employee.create({ data: { organizationId, employeeNumber: `E-${code}`, firstName: "Ana", lastName: "One", employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: start, departmentId, positionId } });
  await prisma.employeeAssignment.create({ data: { employeeId, departmentId, positionId, startDate: start, isCurrent: true } });
  const { id: userId } = await prisma.user.create({ data: { organizationId, email: `adm-${code}@example.test`, firstName: "Alicia", lastName: "Thompson" } });
  const { id: contractId } = await prisma.employmentContract.create({ data: { employeeId, contractType: "PERMANENT", status: "ACTIVE", isCurrent: true, startDate: start, jobTitle: "Accounts Officer", baseSalary: 1000 } });
  return { code, organizationId, positionId, employeeId, userId, contractId };
}

describe.skipIf(!url)("Organisation defaults (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let org: Awaited<ReturnType<typeof makeOrganisation>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
  }, 60_000);
  beforeEach(async () => {
    org = await makeOrganisation(prisma);
    Object.assign(session, { organizationId: org.organizationId, userId: org.userId });
  });
  const mine = () => ({ where: { organizationId: org.organizationId } });
  // Rates are read country-wide, so they must not reach other tests.
  afterEach(async () => {
    await prisma.payeTaxConfig.deleteMany(mine());
    await prisma.healthSurchargeConfig.deleteMany(mine());
    await prisma.nisEarningsClass.deleteMany(mine());
    await prisma.nisClassZRate.deleteMany(mine());
    await prisma.nisEligibilityConfig.deleteMany(mine());
  });
  const add = () => prisma.$executeRaw`SELECT "core"."add_organization_defaults"(${org.organizationId})`;
  const counts = async () => ({
    models: await prisma.employmentModel.count(mine()),
    fields: await prisma.employmentFieldDefinition.count(mine()),
    paye: await prisma.payeTaxConfig.count(mine()),
    nis: await prisma.nisEarningsClass.count(mine()),
    classZ: await prisma.nisClassZRate.count(mine()),
    surcharge: await prisma.healthSurchargeConfig.count(mine()),
  });
  const full = { models: 7, fields: 13, paye: 2, nis: 48, classZ: 48, surcharge: 2 };

  it("lets a new install save a contract", async () => {
    const { createEmploymentContract } = await import("@/src/modules/hr/actions/create-employment-contract");
    const save = async () => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ employeeId: org.employeeId, sourceContractId: org.contractId, contractNumber: `C-${org.code}`, contractType: "PERMANENT", changeType: "INITIAL", formMode: "edit", employmentModelCode: "PERMANENT", startDate: "2026-01-01", jobTitle: "Accounts Officer", positionId: org.positionId, currency: "TTD", baseSalary: "1250", allowances: "[]", leaveYears: "[]" })) form.set(key, value);
      return createEmploymentContract({ status: "idle", message: "" } as never, form).catch((error: { digest?: string }) => {
        if (error.digest?.startsWith("NEXT_REDIRECT")) return "saved";
        throw error;
      });
    };
    expect(JSON.stringify(await save())).toContain("Choose an employment model");
    await add();
    expect(await save()).toBe("saved");
    const contract = await prisma.employmentContract.findUniqueOrThrow({ where: { id: org.contractId } });
    expect(Number(contract.baseSalary)).toBe(1250);
  });

  it("adds each default once", async () => {
    await add();
    expect(await counts()).toEqual(full);
    await add();
    expect(await counts()).toEqual(full);
  });

  it("keeps what an administrator entered", async () => {
    await prisma.employmentModel.create({ data: { organizationId: org.organizationId, code: "FIXED_TERM", name: "Our own contract" } });
    await prisma.payeTaxConfig.create({ data: { organizationId: org.organizationId, personalAllowanceAnnual: 91234, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom: new Date("2026-01-01") } });
    await add();
    expect(await counts()).toEqual({ ...full, paye: 1 });
    expect((await prisma.employmentModel.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "FIXED_TERM" } })).name).toBe("Our own contract");
  });

  it("does not add tax rates to a payroll that is already running", async () => {
    const period = await prisma.payrollPeriod.create({ data: { organizationId: org.organizationId, name: "Oct", year: 2026, periodKey: "2026-10", periodStart: new Date("2026-10-01"), periodEnd: new Date("2026-10-31") } });
    await prisma.payRun.create({ data: { organizationId: org.organizationId, payrollPeriodId: period.id, runNumber: `PR-${org.code}` } });
    await add();
    expect(await counts()).toEqual({ models: 7, fields: 13, paye: 0, nis: 0, classZ: 0, surcharge: 0 });
  });
});
