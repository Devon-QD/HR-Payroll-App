/** The leave policy simulator against a THROW-AWAY database (HR_TEST_DATABASE_URL; never staging). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";
import type { SimulationInput } from "@/src/modules/hr/lib/leave-simulation";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("trying a leave policy (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let simulate: typeof import("./simulate-leave").simulateLeave;
  let validate: typeof import("./validate-contract-leave-request").validateContractLeaveRequest;
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;
  const year = new Date().getUTCFullYear() + 1;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    simulate = (await import("./simulate-leave")).simulateLeave;
    validate = (await import("./validate-contract-leave-request")).validateContractLeaveRequest;
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
    await prisma.leaveEntitlementRule.create({ data: { organizationId: o.organizationId, leaveTypeId: vacation, name: "Everyone", annualEntitlement: 14, effectiveFrom: day("2020-01-01") } });
  });

  /** Every row of every table, so any write at all shows. */
  async function everything(): Promise<Record<string, string>> {
    const tables = await prisma.$queryRaw<{ name: string }[]>`SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1`;
    const out: Record<string, string> = {};
    for (const { name } of tables) {
      const [row] = await prisma.$queryRawUnsafe<{ mark: string }[]>(`SELECT count(*)::text || ':' || coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS mark FROM ${name} t`);
      out[name] = row!.mark;
    }
    return out;
  }
  const ask = (values: Partial<SimulationInput> = {}): SimulationInput => ({ leaveTypeId: vacation, startDate: `${year}-03-01`, endDate: `${year}-03-05`, profileVersionId: null, subject: { kind: "PERSON", employeeId: o.employee.ao1 }, earlier: null, hasDocument: false, event: null, ...values });
  const madeUp = (values: object = {}): SimulationInput["subject"] => ({ kind: "MADE_UP", contractStart: `${year}-01-01`, contractEnd: `${year}-12-31`, serviceFrom: `${year}-01-01`, monthlySalary: 6000, jobClassificationId: null, employmentType: "CONTRACT", routeLikeEmployeeId: null, ...values });
  async function draft() {
    const profile = await prisma.employmentProfile.create({
      data: { organizationId: o.organizationId, name: "Officers", versions: { create: { version: 1, leave: { create: [{ leaveTypeId: vacation, isOffered: true, displayName: "Annual leave", sortOrder: 0 }] }, amounts: { create: [{ leaveTypeId: vacation, daysPerYear: 15, maximumSalary: 5000 }, { leaveTypeId: vacation, daysPerYear: 25, minimumSalary: 5000.01 }] } } } },
      select: { versions: { select: { id: true } } },
    });
    return profile.versions[0]!.id;
  }
  const real = (startDate: string, endDate: string) => validate({ employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: vacation, startDate: day(startDate), endDate: day(endDate) });

  it("changes nothing at all, whatever is tried", async () => {
    await o.leave("ao1", { from: `${year}-06-01`, to: `${year}-06-05` });
    const versionId = await draft();
    const sick = await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "SICK", name: "Sick leave", category: "SICK" } });
    const before = await everything();
    await simulate(o.organizationId, ask());
    await simulate(o.organizationId, ask({ profileVersionId: versionId, earlier: { startDate: `${year}-02-01`, endDate: `${year}-02-05` } }));
    await simulate(o.organizationId, ask({ startDate: `${year + 2}-03-01`, endDate: `${year + 2}-03-02` }));
    await simulate(o.organizationId, ask({ startDate: `${year}-06-02`, endDate: `${year}-06-03` }));
    await simulate(o.organizationId, ask({ leaveTypeId: sick.id }));
    await simulate(o.organizationId, ask({ subject: madeUp(), profileVersionId: versionId }));
    expect(await everything()).toEqual(before);
  });

  it("the database refuses a write inside a trial", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.leaveType.update({ where: { id: vacation }, data: { name: "Changed" } });
      }),
    ).rejects.toThrow(/read-only transaction/);
  });

  it("gives the answer a real request gets, also for a leave year not opened yet", async () => {
    for (const [from, to] of [[`${year}-03-01`, `${year}-03-05`], [`${year}-03-01`, `${year}-04-30`]] as const) {
      const tried = await simulate(o.organizationId, ask({ startDate: from, endDate: to }));
      const answer = await real(from, to).then((row) => Number(row.requestedQuantity), (error: Error) => error.message);
      if (typeof answer === "string") expect(tried.problems).toEqual([answer]);
      else {
        expect(tried).toMatchObject({ allowed: true, daysAsked: answer });
        const row = await prisma.employeeLeaveBalance.findFirstOrThrow({ where: { employeeId: o.employee.ao1, cycleStart: { lte: day(from) }, cycleEnd: { gte: day(from) } } });
        expect(tried.entitlement).toMatchObject({ days: Number(row.entitlement), available: Number(row.availableBalance), after: Number(row.availableBalance) - answer });
      }
    }
  });

  it("reports leave already booked for those days", async () => {
    await o.leave("ao1", { from: `${year}-03-02`, to: `${year}-03-03` });
    expect((await simulate(o.organizationId, ask())).problems.join(" ")).toMatch(/already/i);
  });

  it("tries a draft version on a made-up person by salary, and takes earlier leave off", async () => {
    const versionId = await draft();
    const tried = (monthlySalary: number, earlier: SimulationInput["earlier"] = null) => simulate(o.organizationId, ask({ subject: madeUp({ monthlySalary }), profileVersionId: versionId, earlier }));
    expect(await tried(5000)).toMatchObject({ leaveName: "Annual leave", allowed: true, entitlement: { days: 15, available: 15 } });
    const high = await tried(6000, { startDate: `${year}-02-01`, endDate: `${year}-02-02` });
    expect(high.entitlement!.days).toBe(25);
    expect(high.entitlement!.available).toBeLessThan(25);
    expect(high.warnings.join(" ")).toContain("is a draft");
    expect((await simulate(o.organizationId, ask({ subject: madeUp({ contractEnd: `${year}-02-01` }), profileVersionId: versionId }))).problems.join(" ")).toContain("within the selected contract period");
  });

  it("a draft tried on a real person keeps their used days and never tells their salary", async () => {
    await o.leave("ao1", { from: `${year}-06-01`, to: `${year}-06-05` });
    const versionId = await draft();
    const result = await simulate(o.organizationId, ask({ profileVersionId: versionId }));
    expect(result.entitlement!.days).toBe(15);
    expect(JSON.stringify(result)).not.toMatch(/\$|1000|5000/);
  });

  it("does not try another organisation's people, leave or versions", async () => {
    const other = await makeDbOrg(prisma);
    await expect(simulate(other.organizationId, ask())).rejects.toThrow("isn't available");
    const theirs = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: other.organizationId } })).id;
    await expect(simulate(other.organizationId, ask({ leaveTypeId: theirs }))).rejects.toThrow("couldn't find this person");
    await expect(simulate(other.organizationId, ask({ leaveTypeId: theirs, subject: madeUp(), profileVersionId: await draft() }))).rejects.toThrow("no longer exists");
  });
});
