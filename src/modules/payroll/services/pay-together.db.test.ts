/**
 * Working people out together gives each of them exactly what they get alone:
 * every amount, line and word on the payslip.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { MIXED_MONTH, makeMixedPayGroup } from "./mixed-pay-fixture";

vi.mock("server-only", () => ({}));
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => null }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Working out pay together (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let builder: typeof import("@/src/modules/payroll/lib/build-pay-run-snapshots");
  let group: Awaited<ReturnType<typeof makeMixedPayGroup>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    builder = await import("@/src/modules/payroll/lib/build-pay-run-snapshots");
    group = await makeMixedPayGroup(prisma, 120);
    const { organizationId } = group;
    const effectiveFrom = new Date("2026-01-01");
    await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom, brackets: { create: [{ sortOrder: 1, upToAmount: 1000000, ratePercent: 25 }, { sortOrder: 2, ratePercent: 30 }] } } });
    await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom } });
    for (const [classCode, monthlyMin, monthlyMax, employeeWeeklyAmount] of [["I", 0, 9999.99, 90], ["II", 10000, null, 180]] as const) {
      await prisma.nisEarningsClass.create({ data: { organizationId, classCode, monthlyMin, monthlyMax, employeeWeeklyAmount, employerWeeklyAmount: employeeWeeklyAmount * 2, effectiveFrom } });
    }
  }, 60_000);

  // Rates are read country-wide, so this test's must not reach the next.
  afterAll(async () => {
    const mine = { where: { organizationId: group.organizationId } };
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
  });

  it("gives everybody the same payslip as on their own, to the cent", async () => {
    const together = await builder.buildEmployeePayRunSnapshots(group.people, MIXED_MONTH.periodEnd, MIXED_MONTH);
    expect(together.size).toBe(group.people.length);
    const labels = new Set<string>();
    for (const { employeeId, lineItems } of group.people) {
      const alone = await builder.buildEmployeePayRunSnapshot(employeeId, MIXED_MONTH.periodEnd, { ...MIXED_MONTH, lineItems });
      expect(together.get(employeeId)).toEqual(alone);
      for (const line of [...alone!.snapshot.payslip.earnings, ...alone!.snapshot.payslip.deductions]) labels.add(line.label.replace(/ — .*| \d.*/, ""));
    }
    // The group really holds the unusual cases, so the comparison means something.
    for (const label of ["Hours worked", "Days worked", "Overtime", "Unpaid leave", "Loan", "Unused leave paid out", "Severance pay", "Long illness at reduced pay", "Back pay for"]) {
      expect([...labels]).toContain(label);
    }
  }, 60_000);

  it("leaves out people it can't find, and refuses two organisations at once", async () => {
    const [first] = group.people;
    const found = await builder.buildEmployeePayRunSnapshots([first!, { employeeId: "nobody" }], MIXED_MONTH.periodEnd, MIXED_MONTH);
    expect([...found.keys()]).toEqual([first!.employeeId]);
    const other = await makeMixedPayGroup(prisma, 1);
    await expect(builder.buildEmployeePayRunSnapshots([first!, other.people[0]!], MIXED_MONTH.periodEnd, MIXED_MONTH)).rejects.toThrow("different organisations");
  }, 60_000);
});
