import { beforeEach, describe, expect, it, vi } from "vitest";

const findManyBalances = vi.fn();
const findFirstTransaction = vi.fn();
const createTransaction = vi.fn();
const updateBalance = vi.fn();
const transaction = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    employeeLeaveBalance: {
      findMany: (...args: unknown[]) => findManyBalances(...args),
      update: (...args: unknown[]) => updateBalance(...args),
    },
    leaveBalanceTransaction: {
      findFirst: (...args: unknown[]) => findFirstTransaction(...args),
      create: (...args: unknown[]) => createTransaction(...args),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => transaction(fn),
  },
}));

import { postLeaveAccruals } from "@/src/modules/hr/services/post-leave-accruals";
import { LEAVE_ACCRUAL_REFERENCE_TYPE } from "@/src/modules/hr/lib/leave-accrual";

function monthlyBalance(overrides?: Record<string, unknown>) {
  return {
    id: "bal-1",
    employeeId: "emp-1",
    contractId: "con-1",
    leaveTypeId: "lt-1",
    accrued: { toString: () => "0" },
    availableBalance: { toString: () => "0" },
    employee: {
      organizationId: "org-1",
      employmentType: "PERMANENT",
    },
    leaveType: {
      name: "Vacation",
      entitlementRules: [
        {
          accrualMethod: "MONTHLY",
          accrualAmount: null,
          annualEntitlement: { toString: () => "24" },
          maximumBalance: null,
          employmentType: null,
          organizationId: "org-1",
        },
      ],
    },
    ...overrides,
  };
}

describe("postLeaveAccruals idempotency", () => {
  beforeEach(() => {
    findManyBalances.mockReset();
    findFirstTransaction.mockReset();
    createTransaction.mockReset();
    updateBalance.mockReset();
    transaction.mockReset();
    transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        leaveBalanceTransaction: {
          findFirst: findFirstTransaction,
          create: createTransaction,
        },
        employeeLeaveBalance: {
          update: updateBalance,
        },
      };
      return fn(tx);
    });
  });

  it("skips a second run for the same balance+period reference", async () => {
    findManyBalances.mockResolvedValue([monthlyBalance()]);
    findFirstTransaction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "tx-1" });

    createTransaction.mockResolvedValue({ id: "tx-1" });
    updateBalance.mockResolvedValue({});

    const first = await postLeaveAccruals({
      asOf: new Date("2026-03-10T12:00:00.000Z"),
    });
    expect(first.posted).toBe(1);
    expect(createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          referenceType: LEAVE_ACCRUAL_REFERENCE_TYPE,
          referenceId: "bal-1:2026-03",
        }),
      }),
    );

    const createdCalls = createTransaction.mock.calls.length;

    const second = await postLeaveAccruals({
      asOf: new Date("2026-03-10T12:00:00.000Z"),
    });
    expect(second.posted).toBe(0);
    expect(second.skipped).toBe(1);
    expect(createTransaction.mock.calls.length).toBe(createdCalls);
  });

  it("does not post for annual-grant methods (no matching balances)", async () => {
    findManyBalances.mockResolvedValue([]);

    const result = await postLeaveAccruals({
      asOf: new Date("2026-03-10T12:00:00.000Z"),
    });

    expect(result).toEqual({
      considered: 0,
      posted: 0,
      skipped: 0,
      periodKeys: [],
    });
    expect(createTransaction).not.toHaveBeenCalled();
  });
});
