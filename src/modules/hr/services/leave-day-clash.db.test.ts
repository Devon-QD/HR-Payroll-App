/**
 * Leave is never recorded twice for the same day, against a THROW-AWAY
 * database (HR_TEST_DATABASE_URL, migrations applied; never staging).
 */
import { beforeAll, describe, expect, it } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("leave days taken (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let clash: typeof import("./leave-day-clash");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    clash = await import("./leave-day-clash");
  });

  it("finds the person's live leave on any shared day, of any type, and names it", async () => {
    const o = await makeDbOrg(prisma);
    const held = await o.leave("ao1", { from: "2027-01-04", to: "2027-01-08", status: "APPROVED" });
    const sick = await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "SICK", name: "Sick Leave", category: "SICK" } });
    const at = (from: string, to: string, exceptRequestId?: string) => clash.findLeaveClash(prisma, { employeeId: o.employee.ao1, startDate: day(from), endDate: day(to), exceptRequestId });

    expect(await at("2027-01-08", "2027-01-12")).toMatchObject({ id: held.id, leaveTypeName: "Vacation", employeeName: "Ana One" });
    expect(await at("2027-01-01", "2027-01-04")).toMatchObject({ id: held.id });
    expect(await at("2027-01-06", "2027-01-06")).toMatchObject({ id: held.id });
    // Back to back is fine; so is someone else on the same days.
    expect(await at("2027-01-09", "2027-01-15")).toBeNull();
    expect(await clash.findLeaveClash(prisma, { employeeId: o.employee.ao2, startDate: day("2027-01-04"), endDate: day("2027-01-08") })).toBeNull();
    // A request being changed never clashes with itself.
    expect(await at("2027-01-04", "2027-01-11", held.id)).toBeNull();

    // Another type on the same days still counts (sick leave recorded by HR).
    await prisma.leaveRequest.update({ where: { id: held.id }, data: { leaveTypeId: sick.id, status: "RECEIVED" } });
    expect(await at("2027-01-05", "2027-01-05")).toMatchObject({ leaveTypeName: "Sick Leave", status: "RECEIVED" });
  });

  it("days given up (rejected, cancelled, withdrawn, returned, draft) are free again", async () => {
    const o = await makeDbOrg(prisma);
    const r = await o.leave("ao1", { from: "2027-02-01", to: "2027-02-05" });
    for (const status of ["REJECTED", "CANCELLED", "WITHDRAWN", "RETURNED", "DRAFT"] as const) {
      await prisma.leaveRequest.update({ where: { id: r.id }, data: { status } });
      expect(await clash.findLeaveClash(prisma, { employeeId: o.employee.ao1, startDate: day("2027-02-03"), endDate: day("2027-02-03") })).toBeNull();
    }
    for (const status of ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] as const) {
      await prisma.leaveRequest.update({ where: { id: r.id }, data: { status } });
      expect(await clash.findLeaveClash(prisma, { employeeId: o.employee.ao1, startDate: day("2027-02-03"), endDate: day("2027-02-03") })).not.toBeNull();
    }
  });

  it("two saves for the same person at the same moment: only one gets in", async () => {
    const o = await makeDbOrg(prisma);
    const leaveType = await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } });
    const save = (n: number) =>
      prisma.$transaction(async (tx) => {
        const refused = await clash.refuseLeaveClashInTransaction(tx, { employeeId: o.employee.ao1, startDate: day("2027-03-01"), endDate: day("2027-03-05") });
        if (refused) return refused;
        // Hold the lock a moment so the other save has to wait for it.
        await new Promise((resolve) => setTimeout(resolve, 150));
        await tx.leaveRequest.create({ data: { organizationId: o.organizationId, employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: leaveType.id, requestNumber: `LR-RACE-${o.code}-${n}`, startDate: day("2027-03-0" + n), endDate: day("2027-03-05"), requestedQuantity: 1, status: "PENDING_APPROVAL" } });
        return null;
      });
    const results = await Promise.all([save(1), save(2), save(3)]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    for (const refused of results.filter(Boolean)) expect(refused).toMatch(/^Ana One already has Vacation on these days: LR-RACE-/);
    expect(await prisma.leaveRequest.count({ where: { employeeId: o.employee.ao1 } })).toBe(1);
  });
});
