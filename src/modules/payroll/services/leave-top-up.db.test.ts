/**
 * Leave made up to full pay with the NIS benefit, and paid once in a number
 * of months: over real payslips, month by month.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { PAY_RULES_DEFAULT, PAY_RULES_SETTING_CODE } from "@/src/modules/payroll/lib/pay-rules";
import { unpaidLeaveOn } from "@/src/modules/payroll/lib/gratuity-unpaid-leave";

vi.mock("server-only", () => ({}));
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => null }));

const url = process.env.HR_TEST_DATABASE_URL;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const MONTHS = [["2026-07", "2026-07-31"], ["2026-08", "2026-08-31"], ["2026-09", "2026-09-30"], ["2026-10", "2026-10-31"], ["2026-11", "2026-11-30"]] as const;
const SALARY = 6000;

describe.skipIf(!url)("Leave made up to full pay (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let builder: typeof import("@/src/modules/payroll/lib/build-pay-run-snapshots");
  let taken: typeof import("./record-nis-benefit-taken");
  let organizationId: string;
  let employeeId: string;
  let contractId: string;
  let typeId: string;
  const rates: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    builder = await import("@/src/modules/payroll/lib/build-pay-run-snapshots");
    taken = await import("./record-nis-benefit-taken");
  }, 60_000);

  // Rates are read country-wide, so this test's must not reach the next.
  afterAll(async () => {
    const mine = { where: { organizationId: { in: rates } } };
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
  });

  beforeEach(async () => {
    const code = randomUUID().slice(0, 8);
    organizationId = (await prisma.organization.create({ data: { code, name: `Top ${code}`, shortName: `T ${code}` } })).id;
    if (rates.length === 0) {
      rates.push(organizationId);
      const effectiveFrom = new Date("2026-01-01");
      await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom, brackets: { create: [{ sortOrder: 1, ratePercent: 25 }] } } });
      await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom } });
      await prisma.nisEarningsClass.create({ data: { organizationId, classCode: "I", monthlyMin: 0, monthlyMax: null, employeeWeeklyAmount: 90, employerWeeklyAmount: 180, effectiveFrom } });
    }
    typeId = (await prisma.leaveType.create({ data: { organizationId, code: "MAT", name: "Maternity leave", category: "OTHER", requiresBalance: false, countsCalendarDays: true, paySteps: { count: "EACH_LEAVE", dayUnit: "CALENDAR", steps: [{ days: 30, percent: 100 }, { days: 60, percent: 50 }], after: 0 }, offsetsNisBenefit: true, nisBenefitTopsUp: true, countsFullyForGratuity: true } })).id;
    employeeId = (await prisma.employee.create({ data: { organizationId, employeeNumber: `T-${code}`, firstName: "Test", lastName: "Person", employmentType: "PERMANENT", workforceCategory: "EMPLOYEE", dateOfBirth: day("1995-01-01"), hireDate: day("2024-01-01"), nisNumber: "1", birNumber: "1" } })).id;
    await prisma.payrollProfile.create({ data: { employeeId, paymentMethod: "CASH" } });
    contractId = (await prisma.employmentContract.create({ data: { employeeId, contractType: "FIXED_TERM", status: "ACTIVE", isCurrent: true, startDate: day("2024-01-01"), jobTitle: "Clerk", baseSalary: SALARY, payBasis: "SALARIED", standardHoursPerWeek: 40 } })).id;
  });

  const payRules = (more: object) => prisma.domainSetting.create({ data: { organizationId, settingCode: PAY_RULES_SETTING_CODE, name: "Pay rules", moduleKey: "payroll", dataType: "JSON", status: "ACTIVE", value: { versions: [{ ...PAY_RULES_DEFAULT[0]!, ...more }] } } as never });
  const leave = (from: string, to: string, quantity: number) => prisma.leaveRequest.create({ data: { organizationId, employeeId, contractId, leaveTypeId: typeId, requestNumber: `L-${randomUUID().slice(0, 8)}`, startDate: day(from), endDate: day(to), requestedQuantity: quantity, status: "APPROVED" }, select: { id: true } });
  const benefit = (leaveRequestId: string, amount: number) => prisma.nisBenefitOffset.create({ data: { organizationId, employeeId, leaveRequestId, amount }, select: { id: true } });
  const slipFor = async ([key, end]: (typeof MONTHS)[number]) => (await builder.buildEmployeePayRunSnapshot(employeeId, day(end), { periodStart: day(`${key}-01`), periodEnd: day(end), lineItems: [] }))!.snapshot;
  /** Works the month out and posts it, as a pay run would. */
  const post = async (month: (typeof MONTHS)[number]) => {
    const [key, end] = month;
    const snapshot = await slipFor(month);
    const period = await prisma.payrollPeriod.create({ data: { organizationId, name: key, year: 2026, month: Number(key.slice(5)), periodKey: key, periodStart: day(`${key}-01`), periodEnd: day(end) } });
    const run = await prisma.payRun.create({ data: { organizationId, payrollPeriodId: period.id, runNumber: `PR-${randomUUID().slice(0, 8)}`, status: "POSTED", payeeGroup: "EMPLOYEE" } });
    await prisma.payslip.create({ data: { organizationId, employeeId, payRunId: run.id, payrollPeriodId: period.id, status: "POSTED", currency: "TTD", grossPay: snapshot.payslip.grossPay, totalDeductions: 0, netPay: snapshot.payslip.grossPay, monthlyTaxableEarnings: 0, payeAmount: 0, nisEmployeeAmount: 0, healthSurchargeAmount: 0, baseSalary: SALARY, allowancesTotal: 0, employeeNumber: "T", employeeName: "Test", payFrequency: "MONTHLY", paymentMethod: "CASH", snapshot: snapshot as never } });
    await taken.recordNisBenefitTakenForPayRun(prisma, { payRunId: run.id, postedAt: new Date() });
    return snapshot;
  };
  const line = (snapshot: Awaited<ReturnType<typeof slipFor>>, label: string) => [...snapshot.payslip.earnings, ...snapshot.payslip.deductions].find((row) => row.label === label);
  const TOP_UP = "Maternity leave made up to full pay";

  it("pays the steps, then what NIS didn't cover, so the leave comes to full pay", async () => {
    await payRules({});
    const { id } = await leave("2026-07-06", "2026-10-11", 98);
    const [july, august, september] = [await post(MONTHS[0]), await post(MONTHS[1]), await post(MONTHS[2])];
    expect(line(july, "Maternity leave at reduced pay")).toBeUndefined();
    // 27 of August's days and all of September at half pay.
    expect(line(august, "Maternity leave at reduced pay")!.amount).toBe(-2612.9);
    expect(line(september, "Maternity leave at reduced pay")!.amount).toBe(-3000);
    // Gratuity counts the leave in full.
    expect(unpaidLeaveOn(september)).toBe(0);

    // Nothing is added until the benefit is known.
    expect(line(await slipFor(MONTHS[3]), TOP_UP)).toBeUndefined();
    const offset = await benefit(id, 5000);
    const october = await post(MONTHS[3]);
    expect(line(october, "Maternity leave at reduced pay")!.amount).toBe(-1838.71);
    expect(line(october, TOP_UP)).toMatchObject({ amount: 2451.61, nisBenefit: { offsetId: offset.id } });
    const paid = [july, august, september, october].reduce((sum, slip) => sum + slip.payslip.grossPay, 0);
    expect(Math.round((paid + 5000) * 100) / 100).toBe(4 * SALARY);

    // Once only.
    expect((await prisma.nisBenefitOffset.findUniqueOrThrow({ where: { id: offset.id } })).paidPayRunId).not.toBeNull();
    expect(line(await slipFor(MONTHS[4]), TOP_UP)).toBeUndefined();
  }, 60_000);

  it("adds nothing, and takes nothing off, when NIS paid more than the steps held back", async () => {
    await payRules({});
    const { id } = await leave("2026-07-06", "2026-10-11", 98);
    for (const month of MONTHS.slice(0, 3)) await post(month);
    await benefit(id, 9000);
    const october = await slipFor(MONTHS[3]);
    expect(line(october, TOP_UP)).toBeUndefined();
    expect(october.payslip.grossPay).toBe(SALARY - 1838.71);
  }, 60_000);

  it("works the same after tax, untaxed, and says when a month is missing", async () => {
    await payRules({ unpaidLeaveTax: "AFTER_TAX" });
    const { id } = await leave("2026-07-06", "2026-10-11", 98);
    const august = await post(MONTHS[1]);
    expect(august.payslip.deductions.find((row) => row.label === "Maternity leave at reduced pay")!.amount).toBe(2612.9);
    await post(MONTHS[2]);
    await benefit(id, 5000);
    const october = await slipFor(MONTHS[3]);
    expect(line(october, TOP_UP)!.amount).toBe(2451.61);
    expect(october.payslip.monthlyTaxableEarnings).toBe(SALARY);
    expect(JSON.stringify(october)).toContain("no posted payslip here for 2026-07");
  }, 60_000);

  it("counts calendar days in the steps, with working days' pay when the pay rules say so", async () => {
    await payRules({ unpaidLeave: "WORKING_DAYS" });
    await leave("2026-07-06", "2026-10-11", 98);
    // September is wholly at half pay, so half the month is not paid.
    expect(line(await slipFor(MONTHS[2]), "Maternity leave at reduced pay")!.amount).toBe(-3000);
  }, 60_000);

  it("pays a second leave only after the months the event says", async () => {
    await payRules({});
    const version = await prisma.leaveEventVersion.create({ data: { leaveTypeId: typeId, version: 1, status: "ACTIVATED", effectiveFrom: day("2024-01-01"), kinds: { create: [{ key: "birth", name: "Birth", paidOnceInMonths: 24 }] } }, select: { kinds: { select: { id: true } } } });
    const born = async (from: string, to: string, quantity: number, eventDate: string) => {
      const { id } = await leave(from, to, quantity);
      await prisma.leaveRequestEvent.create({ data: { leaveRequestId: id, eventKindId: version.kinds[0]!.id, eventDate: day(eventDate) } });
      return id;
    };
    const first = await born("2025-01-06", "2025-04-13", 98, "2025-02-10");
    await born("2026-09-01", "2026-09-30", 30, "2026-10-01");
    const september = await slipFor(MONTHS[2]);
    expect(line(september, "Unpaid leave — Maternity leave")!.amount).toBe(-SALARY);
    expect(line(september, "Maternity leave at reduced pay")).toBeUndefined();
    expect(unpaidLeaveOn(september)).toBe(0);
    // The earlier leave never happened: this one is paid again.
    await prisma.leaveRequest.update({ where: { id: first }, data: { status: "CANCELLED" } });
    expect(line(await slipFor(MONTHS[2]), "Unpaid leave — Maternity leave")).toBeUndefined();
  }, 60_000);
});
