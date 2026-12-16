import { describe, expect, it } from "vitest";
import { decrementRecurringBalancesForPayRun } from "@/src/modules/payroll/services/recurring-payroll-balances";

function fakeTransaction() {
  const updates: Array<{ id: string; remaining: string }> = [];
  const row = (id: string, amount: number, remaining: number) => ({
    employeeId: "e1",
    id,
    amount: { toString: () => String(amount) },
    remainingBalance: { toString: () => String(remaining) },
    startDate: new Date("2026-01-01"),
    endDate: null,
    isActive: true,
    definition: { id: `d-${id}`, code: id.toUpperCase(), name: id, kind: "DEDUCTION", category: "LOAN", isTaxable: false, isActive: true },
  });
  const tx = {
    employeePayrollRecurringItem: {
      findMany: async () => [row("loan", 3_000, 9_000), row("cu", 1_500, 4_500)],
      update: async ({ where, data }: { where: { id: string }; data: { remainingBalance: { toString(): string } } }) => {
        updates.push({ id: where.id, remaining: data.remainingBalance.toString() });
      },
    },
  };
  return { tx: tx as never, updates };
}

const period = { employeeIds: ["e1"], periodStart: new Date("2027-01-01"), periodEnd: new Date("2027-01-31") };

describe("loan balances after posting", () => {
  it("go down by the planned amount when nothing was limited", async () => {
    const { tx, updates } = fakeTransaction();
    await decrementRecurringBalancesForPayRun(tx, period);
    expect(updates).toEqual([
      { id: "loan", remaining: "6000" },
      { id: "cu", remaining: "3000" },
    ]);
  });
  it("go down only by what the payslip actually took", async () => {
    const { tx, updates } = fakeTransaction();
    await decrementRecurringBalancesForPayRun(tx, { ...period, takenByEmployee: new Map([["e1", { loan: 3_000, cu: 250.5 }]]) });
    expect(updates).toEqual([
      { id: "loan", remaining: "6000" },
      { id: "cu", remaining: "4249.5" },
    ]);
  });
  it("stay as they are when nothing was taken", async () => {
    const { tx, updates } = fakeTransaction();
    await decrementRecurringBalancesForPayRun(tx, { ...period, takenByEmployee: new Map([["e1", { loan: 0, cu: 0 }]]) });
    expect(updates).toEqual([]);
  });
});
