/**
 * Readiness across the real modules. Skipped unless HR_TEST_DATABASE_URL
 * points at a THROW-AWAY database with the migrations applied.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Employee readiness (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let read: typeof import("./get-employee-readiness").getEmployeeReadiness;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    read = (await import("./get-employee-readiness")).getEmployeeReadiness;
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Readiness ${code}` } });
    const employee = await prisma.employee.create({
      data: { organizationId: org.id, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Tester", employmentType: "PERMANENT", hireDate: new Date("2020-01-01") },
    });
    const state = async () => Object.fromEntries((await read(org.id, employee.id))!.facts.map((f) => [f.key, f.state]));
    return { org, employee, state };
  }

  it("answers for someone who never had an onboarding case, and every module responds", async () => {
    const s = await setup();
    const states = await s.state();
    expect(Object.values(states)).not.toContain("UNKNOWN");
    expect(states).toMatchObject({ "employment:contract": "OUTSTANDING", "placement:position": "OUTSTANDING", "payroll:setup": "OUTSTANDING" });
    expect(await prisma.employeeOnboardingCase.count({ where: { employeeId: s.employee.id } })).toBe(0);
  });

  it("notices work done in another module without anyone ticking it here", async () => {
    const s = await setup();
    const contract = await prisma.employmentContract.create({
      data: { employeeId: s.employee.id, contractType: "PERMANENT", status: "ACTIVE", isCurrent: true, startDate: new Date("2020-01-01"), jobTitle: "Officer", baseSalary: 0 },
    });
    expect(await s.state()).toMatchObject({ "employment:contract": "MET", "payroll:salary": "OUTSTANDING" });
    await prisma.employmentContract.update({ where: { id: contract.id }, data: { baseSalary: 9000 } });
    expect((await s.state())["payroll:salary"]).toBe("MET");
  });

  it("adds equipment issued after the exit began", async () => {
    const s = await setup();
    await prisma.employeeOffboardingCase.create({ data: { organizationId: s.org.id, employeeId: s.employee.id } });
    expect((await s.state())["assets:return"]).toBe("MET");
    await prisma.asset.create({ data: { organizationId: s.org.id, assetNumber: `A-${s.employee.employeeNumber}`, status: "ASSIGNED", assignedEmployeeId: s.employee.id } });
    expect((await s.state())["assets:return"]).toBe("OUTSTANDING");
  });

  it("does not answer for another organisation", async () => {
    const [a, b] = [await setup(), await setup()];
    expect(await read(a.org.id, b.employee.id)).toBeNull();
  });
});
