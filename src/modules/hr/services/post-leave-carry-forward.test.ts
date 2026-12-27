import { beforeEach, describe, expect, it, vi } from "vitest";

const findManyBalances = vi.fn();
const findFirstBalance = vi.fn();
const findUniqueBalance = vi.fn();
const findFirstTransaction = vi.fn();
const createTransaction = vi.fn();
const updateBalance = vi.fn();
const transaction = vi.fn();
const findManyRequestDays = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    employeeLeaveBalance: {
      findMany: (...args: unknown[]) => findManyBalances(...args),
      findFirst: (...args: unknown[]) => findFirstBalance(...args),
      findUnique: (...args: unknown[]) => findUniqueBalance(...args),
      update: (...args: unknown[]) => updateBalance(...args),
    },
    leaveBalanceTransaction: {
      findFirst: (...args: unknown[]) => findFirstTransaction(...args),
      create: (...args: unknown[]) => createTransaction(...args),
    },
    leaveRequestDay: { findMany: (...args: unknown[]) => findManyRequestDays(...args) },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => transaction(fn),
  },
}));

import { postLeaveCarryForwards } from "@/src/modules/hr/services/post-leave-carry-forward";
import { LEAVE_CYCLE_CLOSE_REFERENCE_TYPE } from "@/src/modules/hr/lib/leave-accrual";

function endedBalance() {
  return {
    id: "bal-old",
    employeeId: "emp-1",
    contractId: "con-1",
    leaveTypeId: "lt-1",
    cycleStart: new Date("2025-01-01T00:00:00.000Z"),
    cycleEnd: new Date("2025-12-31T00:00:00.000Z"),
    availableBalance: { toString: () => "5" },
    expired: { toString: () => "0" },
    accrued: { toString: () => "0" },
    carriedForward: { toString: () => "0" },
    openingBalance: { toString: () => "0" },
    entitlement: { toString: () => "14" },
    adjustments: { toString: () => "0" },
    reserved: { toString: () => "0" },
    taken: { toString: () => "0" },
    contract: { endDate: new Date("2026-12-31T00:00:00.000Z") },
    employee: { organizationId: "org-1" },
    leaveType: {
      name: "Vacation",
      carryForwardAllowed: true,
      carryForwardLimit: { toString: () => "3" },
    },
  };
}

describe("postLeaveCarryForwards idempotency", () => {
  beforeEach(() => {
    findManyBalances.mockReset();
    findFirstBalance.mockReset();
    findUniqueBalance.mockReset();
    // Fresh figures: as listed (nothing carried in during the run).
    findUniqueBalance.mockImplementation(async () => {
      const { availableBalance, expired, carriedForward, reserved, taken } =
        endedBalance();
      return { availableBalance, expired, carriedForward, reserved, taken };
    });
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

  it("closes a cycle once and skips on re-run", async () => {
    // First findMany: ended balances; second: carry-expiry candidates (none)
    findManyBalances
      .mockResolvedValueOnce([endedBalance()])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([endedBalance()])
      .mockResolvedValueOnce([]);

    findFirstBalance.mockResolvedValue({
      id: "bal-new",
      employeeId: "emp-1",
      contractId: "con-2",
      leaveTypeId: "lt-1",
      availableBalance: { toString: () => "0" },
      carriedForward: { toString: () => "0" },
    });

    findFirstTransaction
      .mockResolvedValueOnce(null) // outer close check
      .mockResolvedValueOnce(null) // inner close check
      .mockResolvedValueOnce({ id: "close-1" }); // second run outer

    createTransaction.mockResolvedValue({});
    updateBalance.mockResolvedValue({});

    const first = await postLeaveCarryForwards({
      asOf: new Date("2026-01-15T00:00:00.000Z"),
    });
    expect(first.closed).toBe(1);
    expect(first.carried).toBe(1);
    expect(createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
          referenceId: "bal-old",
        }),
      }),
    );

    const writes = createTransaction.mock.calls.length;

    const second = await postLeaveCarryForwards({
      asOf: new Date("2026-01-15T00:00:00.000Z"),
    });
    expect(second.closed).toBe(0);
    expect(second.skipped).toBeGreaterThanOrEqual(1);
    expect(createTransaction.mock.calls.length).toBe(writes);
  });

  it("contract years: the last contract year carries nothing out of the contract", async () => {
    findManyBalances
      .mockResolvedValueOnce([
        { ...endedBalance(), leaveYearBasis: "CONTRACT_YEAR" },
      ])
      .mockResolvedValueOnce([]);
    // No later cycle of the same contract (a renewal would be another contract).
    findFirstBalance.mockResolvedValue(null);
    findFirstTransaction.mockResolvedValue(null);
    createTransaction.mockResolvedValue({});
    updateBalance.mockResolvedValue({});

    const result = await postLeaveCarryForwards({
      asOf: new Date("2026-01-15T00:00:00.000Z"),
    });

    expect(result.closed).toBe(1);
    expect(result.carried).toBe(0);
    expect(findFirstBalance).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ contractId: "con-1", supersededAt: null }),
      }),
    );
    expect(createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          transactionType: "EXPIRY",
          description: "Vacation unused leave lost at the end of the contract.",
        }),
      }),
    );
  });

  describe("carried-over days at the end of their window", () => {
    // 5 carried + 15 new; the window closes 90 days into the year (1 April 2026).
    const run = async (taken: number, laterDays: { leaveDate: Date; quantity: number }[] = []) => {
      const text = (value: number) => ({ toString: () => String(value) });
      findManyBalances.mockResolvedValueOnce([]).mockResolvedValueOnce([
        {
          id: "bal-1",
          employeeId: "emp-1",
          contractId: "con-1",
          leaveTypeId: "lt-1",
          cycleStart: new Date("2026-01-01T00:00:00.000Z"),
          carriedForward: text(5),
          availableBalance: text(20 - taken),
          taken: text(taken),
          reserved: text(0),
          expired: text(0),
          leaveType: { name: "Vacation", carryForwardExpiryDays: 90 },
        },
      ]);
      findManyRequestDays.mockResolvedValue(
        laterDays.map((day) => ({ ...day, leaveRequest: { leaveBalanceId: "bal-1" } })),
      );
      findFirstTransaction.mockResolvedValue(null);
      const result = await postLeaveCarryForwards({ asOf: new Date("2026-04-10T00:00:00.000Z") });
      const left = updateBalance.mock.calls[0]?.[0].data.availableBalance;
      return { expired: result.expiredCarry, left: left == null ? null : Number(left.toString()) };
    };

    it("loses them all when no leave was taken", async () => {
      expect(await run(0)).toEqual({ expired: 1, left: 15 });
    });
    it("loses only the ones not taken", async () => {
      expect(await run(2)).toEqual({ expired: 1, left: 15 });
    });
    it("loses nothing when they were all taken", async () => {
      expect(await run(5)).toEqual({ expired: 0, left: null });
      expect(createTransaction).not.toHaveBeenCalled();
    });
    it("does not count leave taken after the window closed", async () => {
      expect(await run(5, [{ leaveDate: new Date("2026-04-07T00:00:00.000Z"), quantity: 5 }])).toEqual({ expired: 1, left: 10 });
    });
  });
});
