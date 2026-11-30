import { describe, expect, it } from "vitest";

import { deletePayrollPeriodDependents } from "@/src/modules/payroll/lib/delete-payroll-period-dependents";

function recordingClient() {
  const calls: Array<{ model: string; args: unknown }> = [];
  const client = new Proxy(
    {},
    {
      get: (_target, model: string) => ({
        deleteMany: async (args: unknown) => {
          calls.push({ model, args });
          return { count: 0 };
        },
      }),
    },
  );
  return { calls, client };
}

describe("deletePayrollPeriodDependents", () => {
  it("clears remittance ledger rows before leftover payslips", async () => {
    const { calls, client } = recordingClient();

    await deletePayrollPeriodDependents(client as never, { id: "period-1" });

    expect(calls).toEqual([
      {
        model: "statutoryRemittanceLedgerEntry",
        args: { where: { payrollPeriod: { id: "period-1" } } },
      },
      {
        model: "payslip",
        args: { where: { payrollPeriod: { id: "period-1" } } },
      },
    ]);
  });
});
