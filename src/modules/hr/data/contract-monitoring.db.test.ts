/**
 * The Contracts page's shorter read: everything the Current tab shows, and the
 * same number on the Ended tab, without loading contracts that are over.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ organizationId: "" }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({
  getSessionOrganizationId: async () => session.organizationId,
}));

const url = process.env.HR_TEST_DATABASE_URL;
const daysFromToday = (days: number) => {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
};

describe.skipIf(!url)("Contract monitoring (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let read: typeof import("./get-employment-contracts").getContractMonitoringDashboard;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    read = (await import("./get-employment-contracts")).getContractMonitoringDashboard;
  });

  it("leaves out only contracts that are over, and still counts them", async () => {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Contracts ${code}` } });
    session.organizationId = org.id;
    const contracts = [
      { jobTitle: "in force", status: "ACTIVE", isCurrent: true, endDate: daysFromToday(200) },
      { jobTitle: "ends today", status: "ACTIVE", isCurrent: true, endDate: daysFromToday(0) },
      { jobTitle: "no end date", status: "ACTIVE", isCurrent: true, endDate: null },
      { jobTitle: "ended, still current", status: "ACTIVE", isCurrent: true, endDate: daysFromToday(-1) },
      { jobTitle: "draft", status: "DRAFT", isCurrent: false, endDate: daysFromToday(300) },
      { jobTitle: "waiting for a signature", status: "AWAITING_SIGNATURE", isCurrent: false, endDate: null },
      { jobTitle: "expired", status: "EXPIRED", isCurrent: false, endDate: daysFromToday(-400) },
      { jobTitle: "terminated early", status: "TERMINATED", isCurrent: false, endDate: daysFromToday(50) },
      { jobTitle: "replaced and over", status: "SUPERSEDED", isCurrent: false, endDate: daysFromToday(-30) },
      { jobTitle: "replaced", status: "SUPERSEDED", isCurrent: false, endDate: daysFromToday(30) },
    ] as const;
    for (const [index, contract] of contracts.entries()) {
      await prisma.employee.create({
        data: {
          organizationId: org.id,
          employeeNumber: `E${code}${index}`,
          firstName: "Ana",
          lastName: "Tester",
          employmentType: "PERMANENT",
          hireDate: daysFromToday(-800),
          contracts: { create: { ...contract, contractType: "FIXED_TERM", startDate: daysFromToday(-800), baseSalary: 10000 } },
        },
      });
    }

    const [all, live] = [await read(), await read({ scope: "live" })];
    const over = ["expired", "terminated early", "replaced and over", "replaced"];
    expect(all.contracts).toHaveLength(contracts.length);
    expect(live.contracts).toEqual(all.contracts.filter((contract) => !over.includes(contract.positionTitle)));

    // The Ended tab's own rule, over every contract.
    const ended = all.contracts.filter(
      (contract) => contract.expiryCategory === "EXPIRED" || contract.status === "EXPIRED" || contract.status === "TERMINATED",
    );
    expect(ended).toHaveLength(4);
    expect(all.endedCount).toBe(4);
    expect(live.endedCount).toBe(4);
  });
});
