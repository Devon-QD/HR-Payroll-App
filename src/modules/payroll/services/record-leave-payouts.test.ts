import { describe, expect, it } from "vitest";

import { buildPayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { recordLeavePayoutsForPayRun } from "@/src/modules/payroll/services/record-leave-payouts";

const snapshot = buildPayslipSnapshot(
  {
    employee: { id: "e1", employeeNumber: "12", displayName: "Riley Hart", nisNumber: null, birNumber: null },
    period: { label: "June 2027", asOf: "2027-06-30", payFrequency: "Monthly", paymentMethod: "Bank Transfer" },
    currency: "TTD",
    earnings: [
      { label: "Base salary", amount: 5_200, code: "BASE_SALARY" },
      {
        label: "Unused leave paid out",
        amount: 2_880,
        code: "OTHER_EARNING",
        detail: "Vacation: 12 days × 240.00 a day",
        leavePayout: { balanceId: "bal-1", quantity: 12, unit: "DAYS" },
      },
    ],
    baseSalary: 5_200,
    allowancesTotal: 0,
    grossPay: 8_080,
    monthlyTaxableEarnings: 8_080,
    deductions: [],
    totalDeductions: 0,
    netPay: 8_080,
    employerContributions: [],
    bankDistribution: null,
    nis: null,
    paye: null,
    health: null,
    readiness: { isReady: true, blockingIssues: [] },
    warnings: [],
    notes: [],
  } as never,
  { organizationName: "Acme", jobTitle: null, departmentName: null },
);

function fakeTransaction(available: number) {
  const ledger: Array<Record<string, unknown>> = [];
  const balance = { id: "bal-1", employeeId: "e1", contractId: "c1", leaveTypeId: "lt", availableBalance: available, adjustments: 0, leaveType: { name: "Vacation" } };
  const tx = {
    payslip: { findMany: async () => [{ id: "slip-1", snapshot }] },
    leaveBalanceTransaction: {
      findFirst: async () => (ledger.length > 0 ? { id: "t1" } : null),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        ledger.push(data);
        return data;
      },
    },
    employeeLeaveBalance: {
      findUnique: async () => balance,
      update: async ({ data }: { data: { availableBalance: { toString(): string } } }) => {
        balance.availableBalance = Number(data.availableBalance.toString());
        return balance;
      },
    },
  };
  return { tx: tx as never, ledger, balance };
}

describe("recordLeavePayoutsForPayRun", () => {
  it("takes the paid days off the balance once", async () => {
    const { tx, ledger, balance } = fakeTransaction(12);
    const input = { payRunId: "run", runNumber: "PR-1", postedAt: new Date("2027-06-30T12:00:00Z") };
    expect(await recordLeavePayoutsForPayRun(tx, input)).toEqual({ recorded: 1 });
    expect(balance.availableBalance).toBe(0);
    expect(Number(String(ledger[0]!.quantity))).toBe(-12);
    expect(ledger[0]!.referenceType).toBe("PAYSLIP_LEAVE_PAYOUT");
    expect(await recordLeavePayoutsForPayRun(tx, input)).toEqual({ recorded: 0 });
    expect(ledger).toHaveLength(1);
  });

  it("never takes a balance below zero (the cycle close may already have run)", async () => {
    const { tx, ledger, balance } = fakeTransaction(0);
    await recordLeavePayoutsForPayRun(tx, { payRunId: "run", runNumber: "PR-1", postedAt: new Date() });
    expect(balance.availableBalance).toBe(0);
    expect(Number(String(ledger[0]!.balanceAfter))).toBe(0);
  });
});
