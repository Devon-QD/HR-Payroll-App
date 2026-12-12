/**
 * Probation decision database tests: the effect on the contract, one live
 * final decision, withdrawing, and closing after the last working day.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.HR_TEST_DATABASE_URL;
const TODAY = "2026-12-12";
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

describe.skipIf(!url)("Probation decisions (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let service: typeof import("./probation-decisions");
  let where: typeof import("../lib/probation-decision-where");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    service = await import("./probation-decisions");
    where = await import("../lib/probation-decision-where");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Probation ${code}` } });
    const user = await prisma.user.create({
      data: { organizationId: org.id, email: `${code}@example.test`, firstName: "Hana", lastName: "Reid" },
    });
    const employee = await prisma.employee.create({
      data: {
        organizationId: org.id,
        employeeNumber: `E${code}`,
        firstName: "Ana",
        lastName: "Tester",
        employmentType: "PERMANENT",
        hireDate: day("2026-06-15"),
      },
    });
    const contract = await prisma.employmentContract.create({
      data: {
        employeeId: employee.id,
        contractType: "FIXED_TERM",
        status: "ACTIVE",
        isCurrent: true,
        startDate: day("2026-06-15"),
        endDate: day("2027-06-14"),
        probationEndDate: day("2026-12-15"),
        jobTitle: "Officer",
        baseSalary: 10000,
      },
    });
    const actor = { userId: user.id, organizationId: org.id, audit: {}, registry: null };
    const read = () => prisma.employmentContract.findUniqueOrThrow({ where: { id: contract.id } });
    const decide = async (values: Record<string, string>) =>
      service.recordProbationDecision(
        actor,
        {
          contractId: contract.id,
          contractUpdatedAt: (await read()).updatedAt.toISOString(),
          outcome: "",
          newProbationEndDate: "",
          lastWorkingDay: "",
          reason: "",
          authorityType: "",
          authorityNumber: "",
          authorityDate: "",
          registryRecordId: "",
          ...values,
        },
        TODAY,
      );
    const live = () =>
      prisma.employmentProbationDecision.findFirstOrThrow({
        where: { contractId: contract.id, voidedAt: null },
        orderBy: { createdAt: "desc" },
      });
    const waiting = () =>
      prisma.employmentContract.count({ where: { id: contract.id, ...where.probationUndecidedWhere } });
    return { actor, employee, contract, read, decide, live, waiting };
  }

  it("confirms once, with the authority added later, and stops asking", async () => {
    const t = await setup();
    expect(await t.waiting()).toBe(1);
    expect(await t.decide({ outcome: "CONFIRM" })).toMatchObject({ ok: true });
    expect(await t.waiting()).toBe(0);
    expect(await t.read()).toMatchObject({ status: "ACTIVE", isCurrent: true, terminationDate: null });
    expect(await t.decide({ outcome: "END", lastWorkingDay: "2026-12-31", reason: "Late" })).toMatchObject({ ok: false });

    const authority = { authorityType: "BOARD", authorityNumber: "BD 14/2026", authorityDate: "", registryRecordId: "" };
    expect(await service.updateProbationAuthority(t.actor, { decisionId: (await t.live()).id, ...authority }, TODAY)).toMatchObject({ ok: true });
    expect(await t.live()).toMatchObject({ authorityNumber: "BD 14/2026" });

    expect(await service.withdrawProbationDecision(t.actor, { decisionId: (await t.live()).id, reason: "Wrong person" })).toMatchObject({ ok: true });
    expect(await t.waiting()).toBe(1);
    expect(await prisma.employmentProbationDecision.count({ where: { contractId: t.contract.id } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { entityId: t.contract.id } })).toBe(3);
  });

  it("extends, refuses a stale form, and gives the date back when withdrawn", async () => {
    const t = await setup();
    const stale = (await t.read()).updatedAt.toISOString();
    expect(await t.decide({ outcome: "EXTEND", newProbationEndDate: "2027-03-15", reason: "More time" })).toMatchObject({ ok: true });
    expect(iso((await t.read()).probationEndDate)).toBe("2027-03-15");
    expect(await t.waiting()).toBe(1);
    expect(await t.decide({ outcome: "CONFIRM", contractUpdatedAt: stale })).toMatchObject({ ok: false });
    await service.withdrawProbationDecision(t.actor, { decisionId: (await t.live()).id, reason: "Typing mistake" });
    expect(iso((await t.read()).probationEndDate)).toBe("2026-12-15");
  });

  it("keeps the contract active to the last day, then closes it once", async () => {
    const t = await setup();
    expect(await t.decide({ outcome: "END", lastWorkingDay: "2026-12-20", reason: "Not suitable" })).toMatchObject({ ok: true });
    const planned = await t.read();
    expect(planned).toMatchObject({ status: "ACTIVE", isCurrent: true });
    expect(iso(planned.terminationDate)).toBe("2026-12-20");

    expect(await service.closeEndedProbationContracts(t.employee.id, "2026-12-20")).toEqual({ closed: 0 });
    expect(await service.closeEndedProbationContracts(t.employee.id, "2026-12-21")).toEqual({ closed: 1 });
    expect(await service.closeEndedProbationContracts(t.employee.id, "2026-12-21")).toEqual({ closed: 0 });
    const closed = await t.read();
    expect(closed).toMatchObject({ status: "TERMINATED", isCurrent: false, terminationReason: "Not suitable" });
    expect(iso(closed.endDate)).toBe("2027-06-14");
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: t.employee.id } })).employmentStatus).toBe("ACTIVE");
    expect(await service.withdrawProbationDecision(t.actor, { decisionId: (await t.live()).id, reason: "Too late" })).toMatchObject({ ok: false });
  });

  it("withdrawing a planned end clears the last day; a past last day closes at once", async () => {
    const planned = await setup();
    await planned.decide({ outcome: "END", lastWorkingDay: "2026-12-20", reason: "Not suitable" });
    await service.withdrawProbationDecision(planned.actor, { decisionId: (await planned.live()).id, reason: "Changed mind" });
    expect(await planned.read()).toMatchObject({ status: "ACTIVE", terminationDate: null, terminationReason: null });

    const past = await setup();
    await past.decide({ outcome: "END", lastWorkingDay: "2026-12-11", reason: "Not suitable" });
    expect(await past.read()).toMatchObject({ status: "TERMINATED", isCurrent: false });
  });

  it("links a Registry reference as the authority, and refuses one the person cannot use", async () => {
    const t = await setup();
    const organizationId = t.actor.organizationId;
    const type = await prisma.registryReferenceType.create({ data: { organizationId, code: "BN", name: "Board Note" } });
    const record = await prisma.registryRecord.create({
      data: {
        organizationId,
        referenceTypeId: type.id,
        referenceNumber: "BN/2026/014",
        subject: "Confirmation of appointment",
        issuanceStatus: "ISSUED",
        recordDate: day("2026-12-01"),
      },
    });
    const picked = { outcome: "CONFIRM", authorityType: "NOTE", registryRecordId: record.id };
    expect(await t.decide(picked)).toMatchObject({ ok: false });
    expect(await t.waiting()).toBe(1);

    t.actor.registry = {
      userId: t.actor.userId,
      organizationId,
      departmentId: null,
      canViewAll: true,
      canViewConfidential: true,
      canEdit: true,
      linkTargets: { CONTRACT: true },
    } as never;
    expect(await t.decide(picked)).toMatchObject({ ok: true });
    const decision = await t.live();
    expect(decision).toMatchObject({ authorityNumber: "BN/2026/014", registryRecordId: record.id });
    expect(iso(decision.authorityDate)).toBe("2026-12-01");
    expect(
      await prisma.registryLink.count({
        where: { recordId: record.id, targetType: "CONTRACT", targetId: t.contract.id, relation: "AUTHORISES" },
      }),
    ).toBe(1);
  });

  it("saves only one of two decisions sent together, and none from another organisation", async () => {
    const t = await setup();
    const results = await Promise.all([t.decide({ outcome: "CONFIRM" }), t.decide({ outcome: "CONFIRM" })]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const other = await setup();
    const updatedAt = (await other.read()).updatedAt.toISOString();
    expect(
      await service.recordProbationDecision(
        t.actor,
        { contractId: other.contract.id, contractUpdatedAt: updatedAt, outcome: "CONFIRM", newProbationEndDate: "", lastWorkingDay: "", reason: "", authorityType: "", authorityNumber: "", authorityDate: "", registryRecordId: "" },
        TODAY,
      ),
    ).toMatchObject({ ok: false });
  });
});
