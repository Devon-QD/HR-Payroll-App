import { beforeEach, describe, expect, it, vi } from "vitest";

const decrementRecurringBalancesForPayRun = vi.fn();
const recordAuditEvent = vi.fn();

vi.mock("@/src/modules/payroll/services/recurring-payroll-balances", () => ({
  decrementRecurringBalancesForPayRun: (...args: unknown[]) =>
    decrementRecurringBalancesForPayRun(...args),
}));
vi.mock("@/src/modules/audit/services/record-audit-event", () => ({
  recordAuditEvent: (...args: unknown[]) => recordAuditEvent(...args),
}));

import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import type { Prisma } from "@/generated/prisma/client";

import { postPayRunInTransaction } from "./post-pay-run";

function fakeTransaction(claimCount: number) {
  return {
    $executeRaw: vi.fn().mockResolvedValue(1),
    payRun: { updateMany: vi.fn().mockResolvedValue({ count: claimCount }) },
    payslip: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    payrollPeriod: { update: vi.fn().mockResolvedValue({}) },
  };
}

const input = {
  payRun: {
    id: "run-1",
    runNumber: "PR-0001",
    runKind: "REGULAR" as const,
    payrollPeriodId: "period-1",
    payrollPeriod: {
      name: "January 2026",
      periodStart: new Date("2026-01-01"),
      periodEnd: new Date("2026-01-31"),
    },
    payslips: [
      {
        status: "DRAFT" as const,
        employeeId: "emp-1",
        grossPay: "1000",
        totalDeductions: "100",
        netPay: "900",
      },
    ],
  },
  actorUserId: "poster",
  postedAt: new Date("2026-02-01"),
  metadata: { ipAddress: null, userAgent: null, clientHostName: null },
  expectedApprovedById: "approver",
};

describe("postPayRunInTransaction", () => {
  beforeEach(() => {
    decrementRecurringBalancesForPayRun.mockReset();
    decrementRecurringBalancesForPayRun.mockResolvedValue({ updatedCount: 1, taken: [{ itemId: "loan-1", amount: 100 }] });
    recordAuditEvent.mockReset();
  });

  it("claims APPROVED → POSTED for the approval that was checked", async () => {
    const tx = fakeTransaction(1);

    await postPayRunInTransaction(
      tx as unknown as Prisma.TransactionClient,
      input,
    );

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.payRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "run-1", status: "APPROVED", approvedById: "approver" },
      }),
    );
    expect(tx.payslip.updateMany).toHaveBeenCalledTimes(1);
    expect(decrementRecurringBalancesForPayRun).toHaveBeenCalledTimes(1);
    // Kept, so deleting the run can put the balance back.
    expect(recordAuditEvent.mock.calls[0]![1].newValues.recurringTaken).toEqual([{ itemId: "loan-1", amount: 100 }]);
  });

  it("pays only the gratuity an included payslip carries, and frees the other", async () => {
    const settlements = [
      { id: "g-1", organizationId: "org", employeeId: "emp-1", grossAmount: "1000" },
      { id: "g-2", organizationId: "org", employeeId: "emp-2", grossAmount: "1000" },
    ];
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      ...fakeTransaction(1),
      employeeGratuitySettlement: { findMany: vi.fn().mockResolvedValue(settlements), updateMany },
      payrollLineItem: { findMany: vi.fn().mockResolvedValue([{ employeeId: "emp-1", amount: "1000" }]) },
    };

    await postPayRunInTransaction(tx as unknown as Prisma.TransactionClient, input);

    // Lines on payslips left out of the run are never asked for.
    expect(tx.payrollLineItem.findMany.mock.calls[0]![0].where).toMatchObject({ code: "GRATUITY", payslip: { status: "POSTED" } });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ["g-1"] }, status: "SCHEDULED" }, data: { status: "PAID", paidAt: input.postedAt } });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ["g-2"] }, status: "SCHEDULED" }, data: { status: "APPROVED", scheduledAt: null, payRunId: null, payslipId: null } });
  });

  it("refuses a second post without touching payslips or balances", async () => {
    const tx = fakeTransaction(0);

    await expect(
      postPayRunInTransaction(tx as unknown as Prisma.TransactionClient, input),
    ).rejects.toBeInstanceOf(ConcurrentChangeError);

    expect(tx.payslip.updateMany).not.toHaveBeenCalled();
    expect(tx.payrollPeriod.update).not.toHaveBeenCalled();
    expect(decrementRecurringBalancesForPayRun).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});
